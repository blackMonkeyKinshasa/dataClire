import { createClient } from "@/lib/supabase/client";
import { RECEIPT_TYPES, type BudgetCategory, type BudgetLine, type DurationUnit, type Expense, type ExpenseStatus, type Receipt } from "@/lib/budget/budget";
import type { FundingKind, FundingSource, Tranche } from "@/lib/budget/finance";
import { tr } from "@/lib/i18n";
import { compressReceiptPhoto, RECEIPT_TARGET_BYTES } from "@/lib/budget/receipt-photo";

/**
 * Lecture et écriture du budget d'un projet (ADR 0017). La base n'ouvre ces tables
 * qu'aux chercheurs, administrateurs et propriétaires qui voient le projet.
 */

export type BudgetProject = { id: string; name: string };
export type BudgetAgent = { id: string; name: string; pseudonym: string | null; role: "enumerator" | "supervisor" };
export type ProjectBudget = {
  budget: { currency: string; notes: string; starts_on: string | null; ends_on: string | null; approval_threshold: number | null; /** Enquête reprise par les nouvelles lignes ; nulle = commun au projet. */ default_survey_id: string | null } | null;
  /** Gestion financière disponible sur ce serveur (migration 20261227090000). */
  finance: boolean;
  /** Prévisions en nombre × durée (migration 20270111090000). */
  durations: boolean;
  /** Unités 1 et 2 étendues, enquête choisie une fois (migration 20270112090000). */
  units: boolean;
  sources: FundingSource[];
  tranches: Tranche[];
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

/** Projet cloud sans données : assez pour tenir un budget, avec ou sans collecte. */
export async function createBudgetProject(org: string, project: { name: string; discipline?: string }): Promise<Result & { id?: string }> {
  const { data, error } = await createClient()
    .from("research_projects")
    .insert({ org_id: org, name: project.name.trim().slice(0, 200), discipline: project.discipline?.slice(0, 100) || null })
    .select("id")
    .single<{ id: string }>();
  return { error, id: data?.id };
}

const num = (value: unknown) => Number(value ?? 0);

export async function loadProjectBudget(project: string): Promise<ProjectBudget | null> {
  const supabase = createClient();
  // Personnes de terrain : celles de l'organisation du projet (ADR 0020), payables sur tous ses projets.
  const { data: owner } = await supabase.from("research_projects").select("org_id").eq("id", project).maybeSingle<{ org_id: string }>();
  const FIN_BUDGET = "currency, notes, starts_on, ends_on, approval_threshold";
  const FIN_LINE = "id, survey_id, category, label, quantity, unit_cost, amount, notes, funding_id, starts_on, ends_on";
  const FIN_EXPENSE = "id, survey_id, line_id, field_agent_id, category, label, amount, spent_on, payee, reference, notes, funding_id, status, approved_by, approved_at, created_by";
  const read = (budgetCols: string, lineCols: string, expenseCols: string) =>
    Promise.all([
      supabase.from("project_budgets").select(budgetCols).eq("project_id", project).maybeSingle(),
      supabase.from("budget_lines").select(lineCols).eq("project_id", project).order("created_at").limit(2000),
      supabase.from("project_expenses").select(expenseCols).eq("project_id", project).order("spent_on", { ascending: false }).limit(10000),
    ]);
  let finance = true;
  let durations = true;
  let units = true;
  let [budget, lines, expenses] = await read(`${FIN_BUDGET}, default_survey_id`, `${FIN_LINE}, units, duration, duration_unit`, FIN_EXPENSE);
  const outdated = () => [budget.error, lines.error, expenses.error].some((error) => error?.code === "42703" || error?.code === "PGRST204");
  // Serveur sans la migration des unités : enquête choisie ligne par ligne.
  if (outdated()) {
    units = false;
    [budget, lines, expenses] = await read(FIN_BUDGET, `${FIN_LINE}, units, duration, duration_unit`, FIN_EXPENSE);
  }
  // Serveur sans la migration des durées : quantité seule.
  if (outdated()) {
    durations = false;
    [budget, lines, expenses] = await read(FIN_BUDGET, FIN_LINE, FIN_EXPENSE);
  }
  // Serveur sans la migration financière : budget de l'ADR 0017 seul.
  if (outdated()) {
    finance = false;
    [budget, lines, expenses] = await read(
      "currency, notes",
      "id, survey_id, category, label, quantity, unit_cost, amount, notes",
      "id, survey_id, line_id, field_agent_id, category, label, amount, spent_on, payee, reference, notes",
    );
  }
  const [surveys, agents, receipts, sources, tranches] = await Promise.all([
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
    finance
      ? supabase.from("funding_sources").select("id, name, kind, reference, amount, indirect_rate, notes").eq("project_id", project).order("created_at")
      : Promise.resolve({ data: [], error: null }),
    finance
      ? supabase
          .from("funding_tranches")
          .select("id, funding_id, label, expected_on, amount, received_on, received_amount, reference, notes")
          .eq("project_id", project)
          .order("expected_on")
          .limit(2000)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (budget.error || lines.error || expenses.error) return null;
  const b = budget.data as Record<string, unknown> | null;
  return {
    budget: b
      ? {
          currency: b.currency as string,
          notes: (b.notes as string) ?? "",
          starts_on: (b.starts_on as string | null) ?? null,
          ends_on: (b.ends_on as string | null) ?? null,
          approval_threshold: b.approval_threshold == null ? null : num(b.approval_threshold),
          default_survey_id: (b.default_survey_id as string | null) ?? null,
        }
      : null,
    finance,
    durations,
    units,
    sources: ((sources.data ?? []) as FundingSource[]).map((row) => ({ ...row, amount: num(row.amount), indirect_rate: num(row.indirect_rate) })),
    tranches: ((tranches.data ?? []) as Tranche[]).map((row) => ({ ...row, amount: num(row.amount), received_amount: row.received_amount == null ? null : num(row.received_amount) })),
    lines: ((lines.data ?? []) as unknown as BudgetLine[]).map((row) => ({ ...row, quantity: num(row.quantity), units: row.units == null ? null : num(row.units), duration: row.duration == null ? null : num(row.duration), unit_cost: num(row.unit_cost), amount: num(row.amount) })),
    expenses: ((expenses.data ?? []) as unknown as Expense[]).map((row) => ({ ...row, amount: num(row.amount) })),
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

export async function openBudget(org: string, project: string, currency: string, survey?: string): Promise<Result> {
  return createClient()
    .from("project_budgets")
    .insert({ org_id: org, project_id: project, currency, ...(survey ? { default_survey_id: survey } : {}) });
}

/** Enquête des prochaines prévisions et dépenses ; les lignes déjà saisies ne changent pas. */
export async function setBudgetSurvey(project: string, survey: string | null): Promise<Result> {
  return createClient().from("project_budgets").update({ default_survey_id: survey }).eq("project_id", project);
}

export async function setBudgetSettings(
  project: string,
  settings: { starts_on: string | null; ends_on: string | null; approval_threshold: number | null },
): Promise<Result> {
  return createClient().from("project_budgets").update(settings).eq("project_id", project);
}

export async function addFundingSource(
  org: string,
  project: string,
  source: { name: string; kind: FundingKind; reference: string | null; amount: number; indirect_rate: number; notes?: string },
): Promise<Result> {
  return createClient()
    .from("funding_sources")
    .insert({ org_id: org, project_id: project, ...source, notes: source.notes ?? "", created_by: await me() });
}

export async function deleteFundingSource(id: string): Promise<Result> {
  return createClient().from("funding_sources").delete().eq("id", id);
}

export async function addTranche(
  org: string,
  project: string,
  tranche: { funding_id: string; label: string; expected_on: string; amount: number; received_on: string | null; received_amount: number | null; reference: string | null },
): Promise<Result> {
  return createClient()
    .from("funding_tranches")
    .insert({ org_id: org, project_id: project, ...tranche, created_by: await me() });
}

export async function receiveTranche(id: string, received: { received_on: string; received_amount: number; reference: string | null } | null): Promise<Result> {
  const patch = received ?? { received_on: null, received_amount: null };
  return createClient().from("funding_tranches").update(patch).eq("id", id);
}

export async function deleteTranche(id: string): Promise<Result> {
  return createClient().from("funding_tranches").delete().eq("id", id);
}

export async function setExpenseStatus(id: string, status: ExpenseStatus): Promise<Result> {
  return createClient().from("project_expenses").update({ status }).eq("id", id);
}

export async function approveExpense(id: string): Promise<Result> {
  return createClient().rpc("approve_expense", { p_expense: id });
}

/** Nom de la personne connectée, pour la mention « Établi par » des rapports. */
export async function currentUserName(): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", data.user.id).maybeSingle<{ full_name: string | null }>();
  return profile?.full_name || data.user.email || null;
}

/** Identifiant de la personne connectée (séparation des tâches : pas d'approbation de sa propre saisie). */
export async function currentUserId(): Promise<string | null> {
  return me();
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
  line: {
    category: BudgetCategory;
    label: string;
    quantity: number;
    units?: number | null;
    duration?: number | null;
    duration_unit?: DurationUnit | null;
    unit_cost: number;
    survey_id: string | null;
    notes?: string;
    funding_id?: string | null;
    starts_on?: string | null;
    ends_on?: string | null;
  },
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
  expense: Omit<Expense, "id" | "notes" | "approved_by" | "approved_at" | "created_by"> & { notes?: string },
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
export async function uploadReceipt(target: { org: string; project: string; expense: string }, original: File): Promise<Result> {
  // Photo (ADR 0033) : réduite en JPEG avant l'envoi ; un PDF part tel quel.
  let file = original;
  if (original.type.startsWith("image/") && original.size > RECEIPT_TARGET_BYTES) {
    try {
      const blob = await compressReceiptPhoto(original);
      file = new File([blob], original.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
    } catch {
      file = original;
    }
  }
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
  if (error.code === "42501" && error.message?.includes("Séparation")) return tr("Séparation des tâches : une autre personne doit approuver la dépense que vous avez saisie.", "Segregation of duties: someone else must approve an expense you recorded.");
  if (error.code === "42501" && error.message?.includes("Approbation")) return tr("Approbation réservée aux administrateurs et propriétaires.", "Approval is for admins and owners only.");
  const message = error.message ?? "";
  if (message.includes("pending_expenses")) return tr("Examinez d'abord toutes les dépenses déclarées avant de clôturer.", "Review every declared expense before closing.");
  if (message.includes("reason_required")) return tr("Indiquez le motif : le superviseur le verra.", "Give the reason: the supervisor will see it.");
  if (message.includes("already_reviewed")) return tr("Déjà examiné : rechargez la page.", "Already reviewed: reload the page.");
  if (message.includes("mission_closed") || message.includes("Mission clôturée")) return tr("Mission clôturée : rouvrez-la d'abord.", "Mission closed: reopen it first.");
  if (message.includes("dépenses acceptées")) return tr("Cette mission a des dépenses acceptées : clôturez-la au lieu de la supprimer.", "This mission has accepted expenses: close it instead of deleting it.");
  if (message.includes("superviseur actif")) return tr("Choisissez un superviseur actif de l'organisation.", "Choose an active supervisor of the organisation.");
  if (error.code === "42501") return tr("Réservé aux chercheurs, administrateurs et propriétaires du projet.", "Project researchers, admins and owners only.");
  if (error.code === "23514") return tr("Valeur refusée : vérifiez le montant, la date et les libellés.", "Value refused: check the amount, date and labels.");
  if (error.code === "23503") return tr("Enquêteur ou ligne de budget d'un autre projet.", "Enumerator or budget line from another project.");
  if (error.code === "storage") return tr("Envoi du fichier impossible : vérifiez la connexion, le format et la taille (10 Mo).", "Could not upload the file: check the connection, format and size (10 MB).");
  if (error.code === "22023" && error.message?.includes("Dix")) return tr("Dix pièces au plus par dépense.", "Ten receipts at most per expense.");
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202") return tr("Le budget n'est pas encore disponible sur ce serveur.", "The budget is not available on this server yet.");
  return error.message || tr("Enregistrement impossible.", "Could not save.");
}
