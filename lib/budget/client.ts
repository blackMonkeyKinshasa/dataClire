import { createClient } from "@/lib/supabase/client";
import { RECEIPT_TYPES, type BudgetCategory, type BudgetLine, type Expense, type Receipt } from "@/lib/budget/budget";
import { tr } from "@/lib/i18n";

/**
 * Lecture et écriture du budget d'un projet (ADR 0017). La base n'ouvre ces tables
 * qu'aux chercheurs, administrateurs et propriétaires qui voient le projet.
 */

export type BudgetProject = { id: string; name: string };
export type BudgetAgent = { id: string; name: string; pseudonym: string | null; role: "enumerator" | "supervisor" };
export type ProjectBudget = {
  budget: { currency: string; notes: string } | null;
  lines: BudgetLine[];
  expenses: Expense[];
  receipts: Receipt[];
  surveys: Array<{ id: string; title: string }>;
  agents: BudgetAgent[];
};

type Result = { error: { message?: string; code?: string } | null };

export async function budgetProjects(org: string): Promise<BudgetProject[]> {
  const { data } = await createClient()
    .from("research_projects")
    .select("id, name")
    .eq("org_id", org)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(500);
  return (data ?? []) as BudgetProject[];
}

const num = (value: unknown) => Number(value ?? 0);

export async function loadProjectBudget(project: string): Promise<ProjectBudget | null> {
  const supabase = createClient();
  // Personnes de terrain : celles de l'organisation du projet (ADR 0020), payables sur tous ses projets.
  const { data: owner } = await supabase.from("research_projects").select("org_id").eq("id", project).maybeSingle<{ org_id: string }>();
  const [budget, lines, expenses, surveys, agents, receipts] = await Promise.all([
    supabase.from("project_budgets").select("currency, notes").eq("project_id", project).maybeSingle(),
    supabase.from("budget_lines").select("id, survey_id, category, label, quantity, unit_cost, amount, notes").eq("project_id", project).order("created_at").limit(2000),
    supabase
      .from("project_expenses")
      .select("id, survey_id, line_id, field_agent_id, category, label, amount, spent_on, payee, reference, notes")
      .eq("project_id", project)
      .order("spent_on", { ascending: false })
      .limit(10000),
    supabase.from("surveys").select("id, title").eq("project_id", project).order("created_at"),
    supabase
      .from("field_agents")
      .select("id, display_name, pseudonym, role")
      .eq("org_id", owner?.org_id ?? "00000000-0000-0000-0000-000000000000")
      .order("display_name"),
    supabase
      .from("expense_receipts")
      .select("id, expense_id, storage_path, file_name, mime_type, size_bytes, created_at")
      .eq("project_id", project)
      .order("created_at")
      .limit(20000),
  ]);
  if (budget.error || lines.error || expenses.error) return null;
  return {
    budget: budget.data ? { currency: budget.data.currency as string, notes: (budget.data.notes as string) ?? "" } : null,
    lines: (lines.data ?? []).map((row) => ({ ...(row as BudgetLine), quantity: num(row.quantity), unit_cost: num(row.unit_cost), amount: num(row.amount) })),
    expenses: (expenses.data ?? []).map((row) => ({ ...(row as Expense), amount: num(row.amount) })),
    // Serveur sans la migration des pièces : liste vide, le reste du budget fonctionne.
    receipts: receipts.error ? [] : ((receipts.data ?? []) as Receipt[]).map((row) => ({ ...row, size_bytes: num(row.size_bytes) })),
    surveys: (surveys.data ?? []) as Array<{ id: string; title: string }>,
    agents: ((agents.data ?? []) as Array<{ id: string; display_name: string; pseudonym: string | null; role: BudgetAgent["role"] }>).map((row) => ({
      id: row.id,
      name: row.display_name,
      pseudonym: row.pseudonym ?? null,
      role: row.role,
    })),
  };
}

export async function openBudget(org: string, project: string, currency: string): Promise<Result> {
  return createClient().from("project_budgets").insert({ org_id: org, project_id: project, currency });
}

export async function setBudgetCurrency(project: string, currency: string): Promise<Result> {
  return createClient().from("project_budgets").update({ currency }).eq("project_id", project);
}

async function me(): Promise<string | null> {
  const { data } = await createClient().auth.getUser();
  return data.user?.id ?? null;
}

export async function addBudgetLine(
  org: string,
  project: string,
  line: { category: BudgetCategory; label: string; quantity: number; unit_cost: number; survey_id: string | null; notes?: string },
): Promise<Result> {
  return createClient()
    .from("budget_lines")
    .insert({ org_id: org, project_id: project, ...line, notes: line.notes ?? "", created_by: await me() });
}

export async function deleteBudgetLine(id: string): Promise<Result> {
  return createClient().from("budget_lines").delete().eq("id", id);
}

export async function addExpense(
  org: string,
  project: string,
  expense: Omit<Expense, "id" | "notes"> & { notes?: string },
): Promise<Result & { id?: string }> {
  const { data, error } = await createClient()
    .from("project_expenses")
    .insert({ org_id: org, project_id: project, ...expense, notes: expense.notes ?? "", created_by: await me() })
    .select("id")
    .single();
  return { error, id: (data as { id: string } | null)?.id };
}

/** Supprime d'abord les fichiers justificatifs (sinon ils resteraient dans le stockage), puis la dépense. */
export async function deleteExpense(id: string, receipts: Receipt[] = []): Promise<Result> {
  const supabase = createClient();
  const paths = receipts.filter((receipt) => receipt.expense_id === id).map((receipt) => receipt.storage_path);
  if (paths.length) await supabase.storage.from(RECEIPT_BUCKET).remove(paths);
  return supabase.from("project_expenses").delete().eq("id", id);
}

const RECEIPT_BUCKET = "budget-receipts";

/** Dépose une pièce justificative puis l'enregistre ; le fichier est retiré si l'enregistrement échoue. */
export async function uploadReceipt(target: { org: string; project: string; expense: string }, file: File): Promise<Result> {
  const extension = RECEIPT_TYPES[file.type];
  if (!extension) return { error: { code: "23514", message: "type" } };
  const supabase = createClient();
  const path = `${target.org}/${target.project}/${target.expense}/${crypto.randomUUID()}.${extension}`;
  const upload = await supabase.storage.from(RECEIPT_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (upload.error) return { error: { code: "storage", message: upload.error.message } };
  const { error } = await supabase.rpc("add_expense_receipt", { p_expense: target.expense, p_path: path, p_file_name: file.name });
  if (error) await supabase.storage.from(RECEIPT_BUCKET).remove([path]);
  return { error };
}

/** Adresse temporaire (5 min) pour ouvrir ou télécharger une pièce. */
export async function receiptUrl(receipt: Receipt, download = false): Promise<string | null> {
  const { data } = await createClient()
    .storage.from(RECEIPT_BUCKET)
    .createSignedUrl(receipt.storage_path, 300, download ? { download: receipt.file_name } : undefined);
  return data?.signedUrl ?? null;
}

export async function deleteReceipt(receipt: Receipt): Promise<Result> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("delete_expense_receipt", { p_receipt: receipt.id });
  if (error) return { error };
  await supabase.storage.from(RECEIPT_BUCKET).remove([String(data ?? receipt.storage_path)]);
  return { error: null };
}

/** Message lisible pour une erreur d'écriture du budget. */
export function budgetError(error: { message?: string; code?: string } | null): string {
  if (!error) return "";
  if (error.code === "42501") return tr("Réservé aux chercheurs, administrateurs et propriétaires du projet.", "Project researchers, admins and owners only.");
  if (error.code === "23514") return tr("Valeur refusée : vérifiez le montant, la date et les libellés.", "Value refused: check the amount, date and labels.");
  if (error.code === "23503") return tr("Enquêteur ou ligne de budget d'un autre projet.", "Enumerator or budget line from another project.");
  if (error.code === "storage") return tr("Envoi du fichier impossible : vérifiez la connexion, le format et la taille (10 Mo).", "Could not upload the file: check the connection, format and size (10 MB).");
  if (error.code === "22023" && error.message?.includes("Dix")) return tr("Dix pièces au plus par dépense.", "Ten receipts at most per expense.");
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202") return tr("Le budget n'est pas encore disponible sur ce serveur.", "The budget is not available on this server yet.");
  return error.message || tr("Enregistrement impossible.", "Could not save.");
}
