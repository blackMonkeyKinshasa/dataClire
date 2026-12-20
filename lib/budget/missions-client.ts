import { createClient } from "@/lib/supabase/client";
import { uploadReceipt } from "@/lib/budget/client";
import type { BudgetCategory } from "@/lib/budget/budget";
import type { MissionReport, MissionReportKind, MissionReportStatus } from "@/lib/budget/mission-report";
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
  /** Photo du reçu prise par le superviseur (ADR 0025), dans le bucket « mission-receipts ». */
  receiptPath: string | null;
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
  /** Rapports du superviseur (ADR 0024), du plus récent au plus ancien. */
  reports: MissionReport[];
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
  const expenseColumns = "id, mission_id, spent_on, category, label, amount, payee, status, review_note, expense_id, created_at";
  const readExpenses = (columns: string) => supabase.from("mission_expenses").select(columns).eq("project_id", project).order("spent_on").limit(20000);
  const [advances, withReceipts] = await Promise.all([
    supabase.from("mission_advances").select("id, mission_id, amount, given_on, method, reference").eq("project_id", project).order("given_on").limit(5000),
    readExpenses(`${expenseColumns}, receipt_path`),
  ]);
  // Colonne absente (migration 0025 pas encore passée) : dépenses sans photo.
  const expenses = withReceipts.error?.code === "42703" ? await readExpenses(expenseColumns) : withReceipts;
  // Rapports : table absente (migration 0024 pas encore passée) = aucun rapport.
  const reports = await supabase
    .from("mission_reports")
    .select("id, mission_id, kind, period_start, period_end, activities, results, difficulties, recommendations, status, revision, review_note, submitted_at")
    .eq("project_id", project)
    .order("submitted_at", { ascending: false })
    .limit(2000);
  if (reports.error && !["42P01", "PGRST205"].includes(reports.error.code ?? "")) throw reports.error;
  type ReportRow = {
    id: string;
    mission_id: string;
    kind: MissionReportKind;
    period_start: string;
    period_end: string;
    activities: string;
    results: string;
    difficulties: string;
    recommendations: string;
    status: MissionReportStatus;
    revision: number;
    review_note: string;
    submitted_at: string;
  };
  const reportRows = ((reports.error ? [] : reports.data) ?? []) as ReportRow[];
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
    receipt_path?: string | null;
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
  const expenseRows = (expenses.data ?? []) as unknown as ExpenseRow[];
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
        receiptPath: item.receipt_path ?? null,
      })),
    reports: reportRows
      .filter((item) => item.mission_id === row.id)
      .map((item) => ({
        id: item.id,
        kind: item.kind,
        periodStart: item.period_start,
        periodEnd: item.period_end,
        activities: item.activities,
        results: item.results,
        difficulties: item.difficulties,
        recommendations: item.recommendations,
        status: item.status,
        revision: item.revision,
        note: item.review_note,
        submittedAt: item.submitted_at,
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

export async function reviewMissionReport(id: string, approve: boolean, note: string): Promise<Result> {
  return createClient().rpc("review_mission_report", { p_report: id, p_approve: approve, p_note: note });
}

const MISSION_RECEIPTS = "mission-receipts";

/** Adresse temporaire (5 min par défaut) de la photo du reçu. */
export async function missionReceiptUrl(path: string, download?: string, seconds = 300): Promise<string | null> {
  const { data } = await createClient()
    .storage.from(MISSION_RECEIPTS)
    .createSignedUrl(path, seconds, download ? { download } : undefined);
  return data?.signedUrl ?? null;
}

/**
 * Dépense acceptée : sa photo rejoint les pièces justificatives de la dépense du projet
 * (bucket « budget-receipts »), pour l'audit. Vrai si la copie est faite.
 */
export async function copyMissionReceipt(org: string, project: string, missionExpenseId: string, receiptPath: string, reference: string): Promise<boolean> {
  const supabase = createClient();
  const { data } = await supabase.from("mission_expenses").select("expense_id").eq("id", missionExpenseId).maybeSingle();
  const expense = (data as { expense_id: string | null } | null)?.expense_id;
  const url = expense ? await missionReceiptUrl(receiptPath) : null;
  if (!expense || !url) return false;
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) return false;
  const file = new File([await response.blob()], `recu-${reference}.jpg`, { type: "image/jpeg" });
  const { error } = await uploadReceipt({ org, project, expense }, file);
  return !error;
}
