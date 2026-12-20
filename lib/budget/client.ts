import { createClient } from "@/lib/supabase/client";
import type { BudgetCategory, BudgetLine, Expense } from "@/lib/budget/budget";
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
  const [budget, lines, expenses, surveys, agents] = await Promise.all([
    supabase.from("project_budgets").select("currency, notes").eq("project_id", project).maybeSingle(),
    supabase.from("budget_lines").select("id, survey_id, category, label, quantity, unit_cost, amount, notes").eq("project_id", project).order("created_at").limit(2000),
    supabase
      .from("project_expenses")
      .select("id, survey_id, line_id, field_agent_id, category, label, amount, spent_on, payee, reference, notes")
      .eq("project_id", project)
      .order("spent_on", { ascending: false })
      .limit(10000),
    supabase.from("surveys").select("id, title").eq("project_id", project).order("created_at"),
    supabase.from("field_agents").select("id, display_name, pseudonym, role").eq("project_id", project).order("display_name"),
  ]);
  if (budget.error || lines.error || expenses.error) return null;
  return {
    budget: budget.data ? { currency: budget.data.currency as string, notes: (budget.data.notes as string) ?? "" } : null,
    lines: (lines.data ?? []).map((row) => ({ ...(row as BudgetLine), quantity: num(row.quantity), unit_cost: num(row.unit_cost), amount: num(row.amount) })),
    expenses: (expenses.data ?? []).map((row) => ({ ...(row as Expense), amount: num(row.amount) })),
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
): Promise<Result> {
  return createClient()
    .from("project_expenses")
    .insert({ org_id: org, project_id: project, ...expense, notes: expense.notes ?? "", created_by: await me() });
}

export async function deleteExpense(id: string): Promise<Result> {
  return createClient().from("project_expenses").delete().eq("id", id);
}

/** Message lisible pour une erreur d'écriture du budget. */
export function budgetError(error: { message?: string; code?: string } | null): string {
  if (!error) return "";
  if (error.code === "42501") return tr("Réservé aux chercheurs, administrateurs et propriétaires du projet.", "Project researchers, admins and owners only.");
  if (error.code === "23514") return tr("Valeur refusée : vérifiez le montant, la date et les libellés.", "Value refused: check the amount, date and labels.");
  if (error.code === "23503") return tr("Enquêteur ou ligne de budget d'un autre projet.", "Enumerator or budget line from another project.");
  if (error.code === "42P01" || error.code === "PGRST205") return tr("Le budget n'est pas encore disponible sur ce serveur.", "The budget is not available on this server yet.");
  return error.message || tr("Enregistrement impossible.", "Could not save.");
}
