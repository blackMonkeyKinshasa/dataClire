import { createClient } from "@/lib/supabase/client";
import type { BudgetCategory } from "@/lib/budget/budget";
import type { AdvanceMethod, MissionExpenseStatus, MissionStatus, PortfolioMission } from "@/lib/budget/missions";

/**
 * Missions de terrain côté chercheur (ADR 0023). Tables ouvertes aux chercheurs,
 * administrateurs et propriétaires ; dépenses examinées par `review_mission_expense`.
 */

export interface MissionAdvance {
  id: string;
  amount: number;
  givenOn: string;
  method: AdvanceMethod;
  reference: string;
}

export interface MissionExpense {
  id: string;
  spentOn: string;
  category: BudgetCategory;
  label: string;
  amount: number;
  payee: string;
  status: MissionExpenseStatus;
  note: string;
  expenseId: string | null;
  createdAt: string;
}

export interface Mission extends PortfolioMission {
  id: string;
  agentId: string;
  surveyId: string | null;
  title: string;
  place: string;
  lineId: string | null;
  fundingId: string | null;
  notes: string;
  closingNote: string;
  closedAt: string | null;
  advances: MissionAdvance[];
  expenses: MissionExpense[];
}

type Result = { error: { message?: string; code?: string } | null };
const num = (value: unknown) => Number(value ?? 0);

/** `null` : missions pas encore disponibles sur ce serveur (migration absente). */
export async function loadMissions(project: string): Promise<Mission[] | null> {
  const supabase = createClient();
  const missions = await supabase
    .from("field_missions")
    .select("id, agent_id, survey_id, title, place, starts_on, ends_on, budget, line_id, funding_id, notes, status, returned_amount, closing_note, closed_at")
    .eq("project_id", project)
    .order("starts_on", { ascending: false })
    .limit(500);
  if (missions.error) {
    if (["42P01", "PGRST205", "PGRST202"].includes(missions.error.code ?? "")) return null;
    throw missions.error;
  }
  const [advances, expenses] = await Promise.all([
    supabase.from("mission_advances").select("id, mission_id, amount, given_on, method, reference").eq("project_id", project).order("given_on").limit(5000),
    supabase
      .from("mission_expenses")
      .select("id, mission_id, spent_on, category, label, amount, payee, status, review_note, expense_id, created_at")
      .eq("project_id", project)
      .order("spent_on")
      .limit(20000),
  ]);
  if (advances.error) throw advances.error;
  if (expenses.error) throw expenses.error;
  type AdvanceRow = { id: string; mission_id: string; amount: number; given_on: string; method: AdvanceMethod; reference: string };
  type ExpenseRow = {
    id: string;
    mission_id: string;
    spent_on: string;
    category: BudgetCategory;
    label: string;
    amount: number;
    payee: string;
    status: MissionExpenseStatus;
    review_note: string;
    expense_id: string | null;
    created_at: string;
  };
  type MissionRow = {
    id: string;
    agent_id: string;
    survey_id: string | null;
    title: string;
    place: string;
    starts_on: string;
    ends_on: string;
    budget: number;
    line_id: string | null;
    funding_id: string | null;
    notes: string;
    status: MissionStatus;
    returned_amount: number;
    closing_note: string;
    closed_at: string | null;
  };
  const advanceRows = (advances.data ?? []) as AdvanceRow[];
  const expenseRows = (expenses.data ?? []) as ExpenseRow[];
  return ((missions.data ?? []) as MissionRow[]).map((row) => ({
    id: row.id,
    agentId: row.agent_id,
    surveyId: row.survey_id,
    title: row.title,
    place: row.place,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    budget: num(row.budget),
    lineId: row.line_id,
    fundingId: row.funding_id,
    notes: row.notes,
    status: row.status,
    returned: num(row.returned_amount),
    closingNote: row.closing_note,
    closedAt: row.closed_at,
    advances: advanceRows
      .filter((item) => item.mission_id === row.id)
      .map((item) => ({ id: item.id, amount: num(item.amount), givenOn: item.given_on, method: item.method, reference: item.reference })),
    expenses: expenseRows
      .filter((item) => item.mission_id === row.id)
      .map((item) => ({
        id: item.id,
        spentOn: item.spent_on,
        category: item.category,
        label: item.label,
        amount: num(item.amount),
        payee: item.payee,
        status: item.status,
        note: item.review_note,
        expenseId: item.expense_id,
        createdAt: item.created_at,
      })),
  }));
}

async function me(): Promise<string | null> {
  const { data } = await createClient().auth.getUser();
  return data.user?.id ?? null;
}

export async function addMission(
  org: string,
  project: string,
  mission: {
    agent_id: string;
    survey_id: string | null;
    title: string;
    place: string;
    starts_on: string;
    ends_on: string;
    budget: number;
    line_id: string | null;
    funding_id: string | null;
    notes?: string;
  },
): Promise<Result> {
  return createClient()
    .from("field_missions")
    .insert({ org_id: org, project_id: project, ...mission, notes: mission.notes ?? "", created_by: await me() });
}

export async function deleteMission(id: string): Promise<Result> {
  return createClient().from("field_missions").delete().eq("id", id);
}

export async function addAdvance(
  org: string,
  project: string,
  advance: { mission_id: string; amount: number; given_on: string; method: AdvanceMethod; reference: string },
): Promise<Result> {
  return createClient()
    .from("mission_advances")
    .insert({ org_id: org, project_id: project, ...advance, created_by: await me() });
}

export async function deleteAdvance(id: string): Promise<Result> {
  return createClient().from("mission_advances").delete().eq("id", id);
}

export async function reviewMissionExpense(id: string, accept: boolean, note: string): Promise<Result> {
  return createClient().rpc("review_mission_expense", { p_expense: id, p_accept: accept, p_note: note });
}

export async function closeMission(id: string, returned: number, note: string): Promise<Result> {
  return createClient().rpc("close_mission", { p_mission: id, p_returned: returned, p_note: note });
}

export async function reopenMission(id: string): Promise<Result> {
  return createClient().rpc("reopen_mission", { p_mission: id });
}
