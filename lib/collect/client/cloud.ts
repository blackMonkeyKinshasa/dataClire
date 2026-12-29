/**
 * Application enquêteur, mode cloud (ADR 0010) : le téléphone parle directement à
 * Supabase. Session anonyme propre au téléphone, liée à l'enquêteur par son code
 * d'accès (`claim_field_access`). Ni la base ni l'enquêteur ne voient autre chose que
 * les questionnaires attribués ; l'envoi passe par `receive_submissions`, qui recalcule
 * l'empreinte de chaque fiche.
 *
 * Session séparée de celle du site (clé de stockage distincte) : un chercheur qui
 * teste l'application sur son ordinateur ne perd pas sa propre connexion.
 */
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { isFollowUpEnabled } from "@/lib/collect/follow-up-mode";
import { submissionElement } from "@/lib/collect/cloud/payload";
import type { Answers, Question, SurveyForm } from "@/lib/collect/form";
import type { AssignedForm, OutgoingSubmission, SubmissionAck, SurveyStatus } from "@/lib/collect/types";
import type { MissionReport, MissionReportText } from "@/lib/budget/mission-report";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { supabasePublicEnv } from "@/lib/supabase/env";

const STORAGE_KEY = "dataclira-field-auth";

/** Les nouvelles connexions passent par Supabase quand le site a des comptes cloud. */
export function fieldCloudEnabled() {
  return isCloudAuthEnabled();
}

let client: SupabaseClient | null = null;

export function fieldClient(): SupabaseClient {
  if (client) return client;
  const { url, publishableKey } = supabasePublicEnv();
  client = createSupabaseClient(url, publishableKey, {
    auth: { storageKey: STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return client;
}

/** Erreur réseau / session : messages compris par l'écran du téléphone. */
export class FieldCloudError extends Error {}

function failure(error: { message?: string; code?: string; status?: number } | null): never {
  const message = error?.message ?? "";
  // Limite d'envoi par enquêteur (ADR 0033) : occupé, rien n'est perdu, nouvel essai plus tard.
  if (error?.code === "PT429" || /^busy:/.test(message)) throw new FieldCloudError("busy");
  if (error?.code === "54000") throw new FieldCloudError("too_many_attempts");
  if (error?.status === 429) throw new FieldCloudError("too_many_attempts");
  if (/captcha/i.test(message)) throw new FieldCloudError("captcha");
  if (/anonymous/i.test(message)) throw new FieldCloudError("anonymous_disabled");
  if (/fetch|network|Load failed/i.test(message) || !error?.code) throw new FieldCloudError("network");
  throw new FieldCloudError(error.code ?? "network");
}

export async function cloudSignIn(code: string, captchaToken?: string) {
  const supabase = fieldClient();
  const { data: current } = await supabase.auth.getSession();
  if (!current.session) {
    const { error } = await supabase.auth.signInAnonymously({ options: { captchaToken } });
    if (error) failure(error);
  }
  const { data, error } = await supabase.rpc("claim_field_access", { p_code: code.trim().toUpperCase() });
  if (error) failure(error);
  const row = (data as Array<{ agent_id: string; display_name: string; role: string; project_name: string }> | null)?.[0];
  if (!row) throw new FieldCloudError("wrong_code");
  return { id: row.agent_id, name: row.display_name, project: row.project_name, supervisor: row.role === "supervisor" };
}

/** Faux si la session ne correspond plus à un enquêteur actif (code renouvelé, accès retiré). */
export async function cloudSessionValid(agentId: string) {
  const { data, error } = await fieldClient().rpc("current_field_agent");
  if (error) failure(error);
  return data === agentId;
}

/** Questionnaires attribués ; les définitions déjà sur le téléphone ne sont pas relues. */
export async function cloudForms(cached: AssignedForm[]): Promise<AssignedForm[]> {
  const supabase = fieldClient();
  const [{ data, error }, zonesResult, followResult, casesResult] = await Promise.all([
    supabase.rpc("field_assigned_surveys"),
    supabase.rpc("field_my_zones"),
    // Suivi en pause : ni liste de patients ni choix du patient sur le téléphone.
    isFollowUpEnabled() ? supabase.rpc("field_follow_up_surveys") : Promise.resolve({ data: [], error: null }),
    isFollowUpEnabled() ? supabase.rpc("field_my_cases") : Promise.resolve({ data: [], error: null }),
  ]);
  if (error) failure(error);
  // Zones (ADR 0032) : absentes tant que la base ne les connaît pas.
  if (zonesResult.error && zonesResult.error.code !== "PGRST202" && zonesResult.error.code !== "42883") failure(zonesResult.error);
  const zonesBySurvey = new Map<string, Array<{ id: string; path: string; label: string }>>();
  for (const zone of (zonesResult.data ?? []) as Array<{ survey_id: string; zone_id: string; path: string; label: string | null }>) {
    const list = zonesBySurvey.get(zone.survey_id) ?? [];
    list.push({ id: zone.zone_id, path: zone.path, label: zone.label ?? zone.path });
    zonesBySurvey.set(zone.survey_id, list);
  }
  // Suivi de patients (ADR 0035) : absent tant que la base ne le connaît pas.
  const followMissing = (result: { error: { code?: string } | null }) => result.error?.code === "PGRST202" || result.error?.code === "42883";
  if (followResult.error && !followMissing(followResult)) failure(followResult.error);
  if (casesResult.error && !followMissing(casesResult)) failure(casesResult.error);
  const followBySurvey = new Map<string, NonNullable<AssignedForm["followUp"]>>();
  for (const row of (followResult.data ?? []) as Array<{ survey_id: string; days: number | null; keys: string[] | null }>) {
    followBySurvey.set(row.survey_id, { days: row.days, keys: row.keys ?? [], cases: [] });
  }
  type CaseRow = { survey_id: string; case_id: string; code: string; label: string; visits: number; last_visit: string | null; last_values: Record<string, unknown> | null };
  for (const row of (casesResult.data ?? []) as CaseRow[]) {
    followBySurvey.get(row.survey_id)?.cases.push({
      id: row.case_id,
      code: row.code,
      label: row.label,
      visits: Number(row.visits),
      lastVisit: row.last_visit,
      lastValues: row.last_values ?? {},
    });
  }
  type Row = {
    survey_id: string;
    title: string;
    description: string;
    status: SurveyStatus;
    latest_version: number | null;
    quota?: number | null;
    received?: number | null;
  };
  const rows = ((data ?? []) as Row[]).filter((row) => row.latest_version);
  const known = new Map(cached.map((form) => [`${form.surveyId}@${form.version}`, form]));
  const missing = rows.filter((row) => !known.has(`${row.survey_id}@${row.latest_version}`));
  const fetched = new Map<string, { definition: SurveyForm; published_at: string }>();
  for (const row of missing) {
    const version = await supabase
      .from("survey_versions")
      .select("definition, published_at")
      .eq("survey_id", row.survey_id)
      .eq("version", row.latest_version!)
      .single<{ definition: SurveyForm; published_at: string }>();
    if (version.error) failure(version.error);
    fetched.set(`${row.survey_id}@${row.latest_version}`, version.data);
  }
  return rows.map((row) => {
    const key = `${row.survey_id}@${row.latest_version}`;
    const old = known.get(key);
    const fresh = fetched.get(key);
    return {
      surveyId: row.survey_id,
      title: row.title,
      description: row.description,
      version: row.latest_version!,
      publishedAt: fresh?.published_at ?? old?.publishedAt ?? "",
      form: fresh?.definition ?? old!.form,
      status: row.status,
      ...(row.quota ? { quota: row.quota } : {}),
      ...(row.received !== undefined && row.received !== null ? { received: Number(row.received) } : {}),
      ...(zonesBySurvey.has(row.survey_id) ? { zones: zonesBySurvey.get(row.survey_id)!.toSorted((a, b) => a.label.localeCompare(b.label)) } : {}),
      ...(followBySurvey.has(row.survey_id) ? { followUp: followBySurvey.get(row.survey_id)! } : {}),
    };
  });
}

/** Une enquête encadrée par le superviseur et son équipe (field_my_teams, ADR 0019). */
export interface SupervisedSurvey {
  surveyId: string;
  title: string;
  status: SurveyStatus;
  /** Quota de toute l'équipe (ADR 0030) ; absent = aucun. */
  teamQuota?: number;
  members: Array<{
    id: string;
    name: string;
    pseudonym?: string;
    active: boolean;
    lastSeenAt?: string;
    submissions: number;
    lastReceivedAt?: string;
    quota?: number;
  }>;
}

/** Équipes du superviseur connecté, enquête par enquête (nombres seulement, aucune fiche). */
export async function cloudMyTeams(): Promise<SupervisedSurvey[]> {
  const { data, error } = await fieldClient().rpc("field_my_teams");
  if (error) failure(error);
  type Row = {
    survey_id: string;
    survey_title: string;
    survey_status: SurveyStatus;
    team_quota?: number | null;
    enumerator_quota?: number | null;
    enumerator_id: string | null;
    enumerator_name: string | null;
    enumerator_pseudonym: string | null;
    enumerator_active: boolean | null;
    last_seen_at: string | null;
    submissions: number | null;
    last_received_at: string | null;
  };
  const bySurvey = new Map<string, SupervisedSurvey>();
  for (const row of (data ?? []) as Row[]) {
    const entry: SupervisedSurvey = bySurvey.get(row.survey_id) ?? {
      surveyId: row.survey_id,
      title: row.survey_title,
      status: row.survey_status,
      ...(row.team_quota ? { teamQuota: row.team_quota } : {}),
      members: [],
    };
    if (row.enumerator_id) {
      entry.members.push({
        id: row.enumerator_id,
        name: row.enumerator_name ?? "",
        pseudonym: row.enumerator_pseudonym ?? undefined,
        active: row.enumerator_active !== false,
        lastSeenAt: row.last_seen_at ?? undefined,
        submissions: Number(row.submissions ?? 0),
        lastReceivedAt: row.last_received_at ?? undefined,
        ...(row.enumerator_quota ? { quota: row.enumerator_quota } : {}),
      });
    }
    bySurvey.set(row.survey_id, entry);
  }
  return [...bySurvey.values()];
}

/**
 * Superviseur : quota d'un enquêteur de son équipe (null = aucun). La base refuse un
 * total supérieur au quota de l'équipe (erreur 22023, message lisible).
 */
export async function cloudSetQuota(surveyId: string, agentId: string, quota: number | null) {
  const { error } = await fieldClient().rpc("set_field_quota", { p_survey: surveyId, p_agent: agentId, p_quota: quota });
  if (error?.code === "22023") throw new FieldCloudError(error.message);
  if (error) failure(error);
}

export async function cloudSend(batch: OutgoingSubmission[]): Promise<SubmissionAck[]> {
  const { data, error } = await fieldClient().rpc("receive_submissions", {
    p_batch: batch.map((item) => submissionElement(item, item.checksum)),
  });
  if (error) failure(error);
  return (data ?? []) as SubmissionAck[];
}

export async function cloudSignOut() {
  // Session anonyme : on l'oublie localement (les fiches restent sur le téléphone).
  await fieldClient().auth.signOut({ scope: "local" }).catch(() => undefined);
}

/** Demande de correction telle que la base l'envoie (field_open_queries). */
export interface CloudQuery {
  id: string;
  submissionId: string;
  surveyId: string;
  surveyTitle: string;
  version: number;
  message: string;
  fields: string[];
  answers: Answers;
  questions: Question[];
  enteredBy: string | null;
  completedAt: string | null;
  requestedAt: string;
}

/** Fonction absente de la base (migration pas encore appliquée) : la fonction de correction est ignorée. */
function missingFunction(error: { code?: string } | null) {
  return error?.code === "PGRST202" || error?.code === "42883";
}

/** Demandes de correction adressées à l'enquêteur connecté. */
export async function cloudQueries(): Promise<CloudQuery[]> {
  const { data, error } = await fieldClient().rpc("field_open_queries");
  if (missingFunction(error)) return [];
  if (error) failure(error);
  return (data ?? []) as CloudQuery[];
}

/** « answered » : reçue ; « closed » : la demande n'est plus pour lui (annulée, confiée à un autre). */
export async function cloudAnswerQuery(id: string, corrections: Answers, note: string): Promise<"answered" | "closed"> {
  const { data, error } = await fieldClient().rpc("answer_submission_query", { p_query: id, p_corrections: corrections, p_note: note });
  if (error) failure(error);
  return data === "answered" ? "answered" : "closed";
}

/* -------------------------------------------------------------------------- */
/* Signalements de terrain et activité de l'équipe (ADR 0022)                 */
/* -------------------------------------------------------------------------- */

export const FIELD_REPORT_KINDS = ["refusal", "absent", "access", "safety", "questionnaire", "equipment", "other"] as const;
export type FieldReportKind = (typeof FIELD_REPORT_KINDS)[number];
export type FieldReportStatus = "open" | "seen" | "resolved";

/** Signalement tel que la base le renvoie au téléphone. */
export interface FieldReport {
  id: string;
  clientId?: string;
  surveyId: string;
  surveyTitle: string;
  agentName?: string;
  agentPseudonym?: string | null;
  kind: FieldReportKind;
  message: string;
  status: FieldReportStatus;
  note: string;
  createdAt: string;
  handledAt: string | null;
}

/** Demande de correction vue par le superviseur : libellés des questions, jamais les valeurs. */
export interface TeamQuery {
  id: string;
  surveyId: string;
  surveyTitle: string;
  agentName: string | null;
  agentPseudonym: string | null;
  message: string;
  status: "open" | "answered" | "accepted" | "cancelled";
  note: string;
  questions: string[];
  createdAt: string;
  answeredAt: string | null;
  resolvedAt: string | null;
}

export interface TeamActivity {
  reports: FieldReport[];
  queries: TeamQuery[];
}

/** Envoie un signalement ; un renvoi avec le même `clientId` ne crée rien de plus. */
export async function cloudSendReport(report: { clientId: string; surveyId: string; kind: FieldReportKind; message: string }): Promise<string> {
  const { data, error } = await fieldClient().rpc("field_report", {
    p_client: report.clientId,
    p_survey: report.surveyId,
    p_kind: report.kind,
    p_message: report.message,
  });
  if (error) failure(error);
  return data as string;
}

/** Signalements envoyés par la personne connectée (30 derniers jours). */
export async function cloudMyReports(): Promise<FieldReport[]> {
  const { data, error } = await fieldClient().rpc("field_my_reports");
  if (missingFunction(error)) return [];
  if (error) failure(error);
  return (data ?? []) as FieldReport[];
}

/** Superviseur : signalements et demandes de correction de ses équipes. */
export async function cloudTeamActivity(): Promise<TeamActivity> {
  const { data, error } = await fieldClient().rpc("field_team_activity");
  if (missingFunction(error)) return { reports: [], queries: [] };
  if (error) failure(error);
  const value = (data ?? {}) as Partial<TeamActivity>;
  return { reports: value.reports ?? [], queries: value.queries ?? [] };
}

/** Superviseur : signalement « vu » ou « réglé », avec une note facultative. */
export async function cloudHandleReport(id: string, status: "seen" | "resolved", note = ""): Promise<void> {
  const { error } = await fieldClient().rpc("field_handle_report", { p_report: id, p_status: status, p_note: note });
  if (error) failure(error);
}

// ---------------------------------------------------------------------------
// Missions de terrain du superviseur (ADR 0023)
// ---------------------------------------------------------------------------

export interface FieldMissionExpense {
  id: string;
  clientId: string;
  spentOn: string;
  category: string;
  label: string;
  amount: number;
  payee: string;
  status: "submitted" | "accepted" | "rejected";
  /** Motif du refus ou remarque du chercheur. */
  note: string;
  createdAt: string;
  /** Photo du reçu rattachée (ADR 0025). */
  hasReceipt?: boolean;
}

export interface FieldMission {
  id: string;
  title: string;
  place: string;
  project: string;
  surveyTitle: string | null;
  startsOn: string;
  endsOn: string;
  budget: number;
  status: "open" | "closed";
  currency: string;
  returned: number;
  closingNote: string;
  advanced: number;
  expenses: FieldMissionExpense[];
  /** Rapports de mission envoyés au supérieur (ADR 0024). */
  reports: MissionReport[];
}

/** Missions confiées au superviseur connecté (ouvertes, ou clôturées depuis moins de 90 jours). */
export async function cloudMyMissions(): Promise<FieldMission[]> {
  const { data, error } = await fieldClient().rpc("field_my_missions");
  if (missingFunction(error)) return [];
  if (error) failure(error);
  return ((data ?? []) as FieldMission[]).map((mission) => ({
    ...mission,
    budget: Number(mission.budget),
    returned: Number(mission.returned),
    advanced: Number(mission.advanced),
    expenses: (mission.expenses ?? []).map((expense) => ({ ...expense, amount: Number(expense.amount) })),
    reports: mission.reports ?? [],
  }));
}

/** Déclare une dépense de mission ; le renvoi avec le même clientId est sans effet. */
export async function cloudMissionExpense(expense: {
  clientId: string;
  missionId: string;
  spentOn: string;
  category: string;
  label: string;
  amount: number;
  payee: string;
}): Promise<string> {
  const { data, error } = await fieldClient().rpc("field_mission_expense", {
    p_client: expense.clientId,
    p_mission: expense.missionId,
    p_spent_on: expense.spentOn,
    p_category: expense.category,
    p_label: expense.label,
    p_amount: expense.amount,
    p_payee: expense.payee,
  });
  if (error) failure(error);
  return data as string;
}

/** Retire une dépense pas encore examinée. */
export async function cloudWithdrawMissionExpense(id: string): Promise<boolean> {
  const { data, error } = await fieldClient().rpc("field_withdraw_mission_expense", { p_expense: id });
  if (error) failure(error);
  return data === "withdrawn";
}

const MISSION_RECEIPTS = "mission-receipts";

/**
 * Envoie la photo du reçu d'une dépense déjà déclarée puis la rattache. Un fichier déjà
 * déposé (envoi précédent coupé avant le rattachement) est gardé tel quel.
 */
export async function cloudMissionReceipt(agentId: string, clientId: string, photo: Blob): Promise<void> {
  const supabase = fieldClient();
  const path = `${agentId}/${clientId}.jpg`;
  const upload = await supabase.storage.from(MISSION_RECEIPTS).upload(path, photo, { contentType: "image/jpeg", upsert: false });
  if (upload.error) {
    const status = String((upload.error as { statusCode?: string | number }).statusCode ?? "");
    const duplicate = status === "409" || /exists|duplicate/i.test(upload.error.message);
    if (!duplicate) {
      if (/fetch|network|Load failed/i.test(upload.error.message) || upload.error.name === "StorageUnknownError") throw new FieldCloudError("network");
      throw new FieldCloudError("receipt_refused");
    }
  }
  const { error } = await supabase.rpc("field_mission_expense_receipt", { p_client: clientId });
  if (error) failure(error);
}

/** Espace des fichiers joints des fiches (ADR 0034) : `{enquête}/{fiche}/{fichier}`. */
export const SURVEY_MEDIA = "survey-media";

/**
 * Dépose un fichier joint d'une fiche déjà reçue. Déjà déposé (envoi précédent coupé
 * après l'écriture) : considéré comme reçu.
 */
export async function cloudUploadMedia(surveyId: string, submissionId: string, fileName: string, blob: Blob, mime: string): Promise<void> {
  const upload = await fieldClient().storage.from(SURVEY_MEDIA).upload(`${surveyId}/${submissionId}/${fileName}`, blob, { contentType: mime, upsert: false });
  if (!upload.error) return;
  const status = String((upload.error as { statusCode?: string | number }).statusCode ?? "");
  if (status === "409" || /exists|duplicate/i.test(upload.error.message)) return;
  if (/fetch|network|Load failed/i.test(upload.error.message) || upload.error.name === "StorageUnknownError") throw new FieldCloudError("network");
  throw new FieldCloudError(status === "413" || /size|large/i.test(upload.error.message) ? "too_large" : "media_refused");
}

/** Retire la photo d'une dépense encore à examiner (avant de retirer la dépense). */
export async function cloudRemoveMissionReceipt(agentId: string, clientId: string): Promise<void> {
  await fieldClient().storage.from(MISSION_RECEIPTS).remove([`${agentId}/${clientId}.jpg`]);
}

/** Envoie un rapport de mission (ou le renvoie complété : `reportId`). Renvoi sans effet avec le même clientId. */
export async function cloudMissionReport(report: MissionReportText & { clientId: string; missionId: string; reportId: string | null }): Promise<string> {
  const { data, error } = await fieldClient().rpc("field_mission_report", {
    p_client: report.clientId,
    p_mission: report.missionId,
    p_kind: report.kind,
    p_period_start: report.periodStart,
    p_period_end: report.periodEnd,
    p_activities: report.activities,
    p_results: report.results,
    p_difficulties: report.difficulties,
    p_recommendations: report.recommendations,
    p_report: report.reportId,
  });
  if (error) failure(error);
  return data as string;
}
