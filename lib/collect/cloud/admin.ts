"use client";

/**
 * Espace chercheur de la collecte, version cloud (ADR 0010) : mêmes requêtes que
 * l'API du serveur local (`/api/collect/admin/*`), servies directement par Supabase.
 * Les droits sont ceux de la base (RLS + fonctions `security definer`) : chercheur
 * et plus sur le projet choisi. Aucun mot de passe superviseur ni code d'installation.
 *
 * Les écrans appellent `api(chemin, { method, body })` sans savoir quel mode tourne
 * (voir `components/collect/collect-api.tsx`).
 */
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/components/collect/admin-api";
import { submissionElement } from "@/lib/collect/cloud/payload";
import { checkForm, formSignature, UUID_RE, type SurveyForm } from "@/lib/collect/form";
import type { EnumeratorInfo, OutgoingSubmission, Submission, SubmissionQuery, Survey, SurveyFieldReport, SurveyStatus, SurveyTeams } from "@/lib/collect/types";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";
import { parseRecordsQuery, toSummary, type RecordsPage } from "@/lib/collect/large";
import { toCoverage, ZONES_BATCH, type ZoneRow } from "@/lib/collect/census";
import { FOLLOW_UP_BATCH, type CaseRow, type VisitRow } from "@/lib/collect/follow-up";
import type { FollowUpCase, FollowUpData, FollowUpVisit } from "@/lib/collect/types";

export type AdminInit = { method?: string; body?: unknown };

type VersionRow = { version: number; definition?: SurveyForm; signature: string; published_at: string };
type SurveyRow = {
  id: string;
  org_id: string;
  title: string;
  description: string;
  status: SurveyStatus;
  draft: SurveyForm;
  created_at: string;
  updated_at: string;
  survey_versions: VersionRow[];
};
type AgentRow = {
  id: string;
  display_name: string;
  pseudonym?: string | null;
  phone: string | null;
  code_hint: string | null;
  revoked_at: string | null;
  last_seen_at: string | null;
  created_at: string;
  /** Superviseur choisi par l'organisation (ADR 0020) ; absent avant la migration. */
  supervisor_id?: string | null;
  survey_assignments: { survey_id: string }[];
};

const SURVEY_FULL = "id, org_id, title, description, status, draft, created_at, updated_at, survey_versions(version, definition, signature, published_at)";
const AGENT_BASE = "id, display_name, pseudonym, phone, code_hint, revoked_at, last_seen_at, created_at";
const AGENT_COLUMNS = `${AGENT_BASE}, supervisor_id, survey_assignments(survey_id)`;
/** Avant la migration 20261226090000 : pas de colonne `supervisor_id`. */
const AGENT_COLUMNS_V1 = `${AGENT_BASE}, survey_assignments(survey_id)`;
const PAGE = 1000;
const MAX_BATCH = 50;

const BASE_COLUMNS = "id, survey_id, version, agent_id, source, answers, started_at, completed_at, received_at, checksum, status, server_issues, revision, revised_at";
/** Avec la zone (ADR 0032) ; sans, tant que la base ne la connaît pas (colonne absente). */
const SUBMISSION_COLUMNS = `${BASE_COLUMNS}, zone_path`;
/** Avec le dossier suivi (ADR 0035) : code du patient de la visite. */
const CASE_COLUMNS = `${SUBMISSION_COLUMNS}, follow_up_case:follow_up_cases(code)`;
const missingColumn = (error: { code?: string } | null) => error?.code === "42703" || error?.code === "PGRST204" || error?.code === "PGRST200";
type SubmissionRow = {
  id: string;
  survey_id: string;
  version: number;
  agent_id: string | null;
  source: "agent" | "member" | "public";
  answers: Submission["answers"];
  started_at: string | null;
  completed_at: string | null;
  received_at: string;
  checksum: string;
  status: "received" | "review";
  server_issues: Array<{ question: string; issue: string }>;
  revision?: number | null;
  revised_at?: string | null;
  zone_path?: string | null;
  follow_up_case?: { code: string } | null;
};

function toSubmission(row: SubmissionRow): Submission {
  return {
    id: row.id,
    surveyId: row.survey_id,
    version: row.version,
    enumeratorId: row.agent_id ?? (row.source === "public" ? PUBLIC_SOURCE : MEMBER_SOURCE),
    answers: row.answers,
    startedAt: row.started_at ?? "",
    completedAt: row.completed_at ?? "",
    receivedAt: row.received_at,
    checksum: row.checksum,
    status: row.status === "review" ? "review" : "ok",
    ...(row.server_issues?.length ? { issues: row.server_issues } : {}),
    ...(row.revision && row.revision > 1 ? { revision: row.revision, revisedAt: row.revised_at ?? undefined } : {}),
    ...(row.zone_path ? { zonePath: row.zone_path } : {}),
    ...(row.follow_up_case?.code ? { caseCode: row.follow_up_case.code } : {}),
  };
}

/** Identifiant d'enquêteur des fiches sans enquêteur (import de sauvegarde, lien public). */
export const MEMBER_SOURCE = "_member";
export const PUBLIC_SOURCE = "_public";

/** Erreur Supabase → code compris par `apiErrorMessage`. */
export function toApiError(error: PostgrestError | Error | { message?: string; code?: string } | null): ApiError {
  const code = (error as { code?: string } | null)?.code ?? "";
  const message = error?.message ?? "";
  if (/fetch|network|Failed to fetch|Load failed/i.test(message) && !code) return new ApiError("network", 0);
  if (code === "PGRST301" || code === "401" || /JWT/i.test(message)) return new ApiError("unauthorized", 401);
  if (code === "P0002" || code === "PGRST116") return new ApiError("not_found", 404);
  if (code === "42501") return new ApiError("forbidden", 403);
  if (code === "22023") {
    // Quotas (ADR 0030) : le message de la base est déjà clair (reste, total de l'équipe).
    if (/^Quota/.test(message)) return new ApiError("quota", 409, message);
    // Fonctions des demandes de correction : « code: explication ».
    const tagged = /^(no_agent|no_field|unknown_field|no_message|query_exists|bad_state|not_assignable|bad_action):/.exec(message);
    if (tagged) return new ApiError(tagged[1], 409);
    if (/ferm/i.test(message)) return new ApiError("survey_closed", 409);
    if (/vide/i.test(message)) return new ApiError("form_invalid", 422, [{ kind: "empty" }]);
    if (/publier une version|brouillon/i.test(message)) return new ApiError("not_published", 409);
    if (/Attribution/i.test(message)) return new ApiError("not_assignable", 409);
    if (/Équipe/i.test(message)) return new ApiError("not_supervisor", 409);
    // Zones du recensement (ADR 0032) : le message de la base dit quelle ligne ne va pas.
    if (/zone|Niveaux/i.test(message)) return new ApiError("zones_invalid", 422, message);
  }
  if (code === "55000") return new ApiError("zones_in_use", 409);
  if (code === "23514" || code === "22001") return new ApiError("too_large", 413);
  return new ApiError(code || "network", 500, message);
}

function check<T>(result: { data: T | null; error: PostgrestError | null }): T {
  if (result.error) throw toApiError(result.error);
  return result.data as T;
}

const byVersion = (a: { version: number }, b: { version: number }) => a.version - b.version;

export function surveyFromRow(row: SurveyRow): Survey {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    draft: row.draft?.questions ? row.draft : { questions: [] },
    versions: [...row.survey_versions].sort(byVersion).map((version) => ({
      version: version.version,
      publishedAt: version.published_at,
      form: version.definition ?? { questions: [] },
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function enumeratorFromRow(row: AgentRow): EnumeratorInfo {
  return {
    id: row.id,
    name: row.display_name,
    pseudonym: row.pseudonym ?? undefined,
    phone: row.phone ?? undefined,
    surveyIds: row.survey_assignments.map((item) => item.survey_id),
    active: !row.revoked_at,
    createdAt: row.created_at,
    codeHint: row.code_hint ?? "",
    lastSeenAt: row.last_seen_at ?? undefined,
    ...(row.supervisor_id !== undefined ? { supervisorId: row.supervisor_id } : {}),
  };
}

/** Le brouillon diffère-t-il de la dernière version publiée ? (signature enregistrée à la publication) */
export function draftDiffers(draft: SurveyForm, versions: Pick<VersionRow, "version" | "signature">[]) {
  const latest = versions.toSorted(byVersion).at(-1);
  return !latest || latest.signature !== formSignature(draft);
}

export function createCloudAdmin(projectId: string, client?: SupabaseClient) {
  const supabase = client ?? createClient();

  async function survey(id: string): Promise<Survey> {
    const row = check(
      await supabase.from("surveys").select(SURVEY_FULL).eq("id", id).eq("project_id", projectId).maybeSingle<SurveyRow>(),
    );
    if (!row) throw new ApiError("not_found", 404);
    return surveyFromRow(row);
  }

  let orgOfProject: Promise<string> | null = null;
  function projectOrg(): Promise<string> {
    orgOfProject ??= (async () => {
      const row = check(await supabase.from("research_projects").select("org_id").eq("id", projectId).maybeSingle<{ org_id: string }>());
      if (!row) throw new ApiError("not_found", 404);
      return row.org_id;
    })();
    // Un échec (réseau) n'est pas gardé : l'appel suivant réessaie.
    orgOfProject.catch(() => (orgOfProject = null));
    return orgOfProject;
  }

  async function listSurveys() {
    type Row = Omit<SurveyRow, "survey_versions"> & {
      survey_versions: Pick<VersionRow, "version" | "signature">[];
    };
    const rows = check(
      await supabase
        .from("surveys")
        .select("id, org_id, title, description, status, draft, created_at, updated_at, survey_versions(version, signature)")
        .eq("project_id", projectId)
        .order("updated_at", { ascending: false })
        .returns<Row[]>(),
    );
    const counts = await submissionCounts(rows.map((row) => row.id));
    return {
      surveys: rows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        status: row.status,
        version: row.survey_versions.reduce((max, item) => Math.max(max, item.version), 0),
        questions: row.draft?.questions?.length ?? 0,
        submissions: counts.get(row.id) ?? 0,
        updatedAt: row.updated_at,
        hasDraftChanges: draftDiffers(row.draft ?? { questions: [] }, row.survey_versions),
      })),
    };
  }

  /**
   * Fiches par enquête : synthèse de la base (ADR 0031) ; avant la migration, comptage
   * direct (une requête par enquête, comme avant).
   */
  async function submissionCounts(ids: string[]): Promise<Map<string, number>> {
    const { data, error } = await supabase.rpc("project_submission_counts", { p_project: projectId });
    if (!error) return new Map(((data ?? []) as Array<{ survey_id: string; received: number }>).map((row) => [row.survey_id, Number(row.received)]));
    if (error.code !== "PGRST202" && error.code !== "42883") throw error;
    const entries = await Promise.all(
      ids.map(async (id) => {
        const { count } = await supabase.from("submissions").select("id", { count: "exact", head: true }).eq("survey_id", id);
        return [id, count ?? 0] as const;
      }),
    );
    return new Map(entries);
  }

  async function createSurvey(body: { title?: string; description?: string }) {
    const title = (body.title ?? "").trim().slice(0, 200);
    if (!title) throw new ApiError("missing_title", 400);
    const org = await projectOrg();
    const id = crypto.randomUUID();
    check(
      await supabase.from("surveys").insert({
        id,
        org_id: org,
        project_id: projectId,
        title,
        description: (body.description ?? "").slice(0, 2000),
        draft: { questions: [] },
      }),
    );
    return { survey: await survey(id) };
  }

  async function updateSurvey(id: string, patch: { title?: string; description?: string; draft?: SurveyForm; status?: SurveyStatus }) {
    const changes: Record<string, unknown> = {};
    if (typeof patch.title === "string") {
      if (!patch.title.trim()) throw new ApiError("missing_title", 400);
      changes.title = patch.title.trim().slice(0, 200);
    }
    if (typeof patch.description === "string") changes.description = patch.description.slice(0, 2000);
    if (patch.draft !== undefined) {
      if (!Array.isArray(patch.draft?.questions) || patch.draft.questions.length > 500) throw new ApiError("bad_form", 400);
      changes.draft = patch.draft;
    }
    if (patch.status) {
      if (!["draft", "open", "closed"].includes(patch.status)) throw new ApiError("bad_status", 400);
      changes.status = patch.status;
    }
    if (Object.keys(changes).length) {
      const updated = check(await supabase.from("surveys").update(changes).eq("id", id).eq("project_id", projectId).select("id"));
      if (!updated.length) throw new ApiError("not_found", 404);
    }
    return { survey: await survey(id) };
  }

  async function publish(id: string) {
    const current = await survey(id);
    const problems = checkForm(current.draft);
    if (problems.length) throw new ApiError("form_invalid", 422, problems);
    const latest = current.versions.at(-1);
    if (latest && formSignature(latest.form) === formSignature(current.draft)) throw new ApiError("nothing_to_publish", 409);
    check(
      await supabase.rpc("publish_survey_version", {
        p_survey: id,
        p_definition: current.draft,
        p_signature: formSignature(current.draft),
      }),
    );
    // Une enquête déjà publiée puis remise « en collecte » garde son statut ; une
    // première publication l'ouvre (fait par la fonction).
    return { survey: await survey(id), problems: [] };
  }

  /** Personnes de terrain de l'organisation du projet (ADR 0020 : elles appartiennent à l'organisation). */
  async function agentsQuery(role?: "enumerator" | "supervisor", id?: string) {
    const org = await projectOrg();
    const run = (columns: string) => {
      let query = supabase.from("field_agents").select(columns).eq("org_id", org);
      if (role) query = query.eq("role", role);
      if (id) query = query.eq("id", id);
      return query.order("created_at", { ascending: true }).returns<AgentRow[]>();
    };
    const first = await run(AGENT_COLUMNS);
    return first.error?.code === "42703" ? run(AGENT_COLUMNS_V1) : first;
  }

  async function agentNames() {
    const org = await projectOrg();
    const rows = check(
      await supabase.from("field_agents").select("id, display_name").eq("org_id", org).returns<{ id: string; display_name: string }[]>(),
    );
    return Object.fromEntries(rows.map((row) => [row.id, row.display_name]));
  }

  /**
   * Pseudonymes du projet (ADR 0017), lisibles par l'analyste qui ne voit pas les noms.
   * `{}` si la base ne les connaît pas encore : l'import garde alors l'identifiant technique.
   */
  async function agentPseudonyms(): Promise<Record<string, string>> {
    const { data, error } = await supabase.rpc("project_agent_pseudonyms", { p_project: projectId });
    if (error || !Array.isArray(data)) return {};
    return Object.fromEntries((data as Array<{ agent_id: string; pseudonym: string }>).map((row) => [row.agent_id, row.pseudonym]));
  }

  async function surveyData(id: string) {
    const [loaded, names, pseudonyms, teams] = await Promise.all([
      survey(id),
      agentNames(),
      agentPseudonyms(),
      // Équipes (ADR 0019) ; absentes si la base ne les connaît pas encore.
      supabase.from("survey_assignments").select("agent_id, supervisor_id").eq("survey_id", id).not("supervisor_id", "is", null),
    ]);
    const supervisorOf = teams.error
      ? undefined
      : Object.fromEntries(
          ((teams.data ?? []) as Array<{ agent_id: string; supervisor_id: string }>).map((row) => [row.agent_id, pseudonyms[row.supervisor_id] ?? row.supervisor_id]),
        );
    const rows: SubmissionRow[] = [];
    let columns = CASE_COLUMNS;
    for (let from = 0; ; from += PAGE) {
      const read = () => supabase.from("submissions").select(columns).eq("survey_id", id).order("seq", { ascending: true }).range(from, from + PAGE - 1).returns<SubmissionRow[]>();
      let result = await read();
      // Base plus ancienne : sans dossier (ADR 0035), puis sans zone (ADR 0032).
      while (missingColumn(result.error) && columns !== BASE_COLUMNS) {
        columns = columns === CASE_COLUMNS ? SUBMISSION_COLUMNS : BASE_COLUMNS;
        result = await read();
      }
      const page = check(result);
      rows.push(...page);
      if (page.length < PAGE) break;
    }
    const submissions = rows.map(toSubmission);
    return {
      survey: loaded,
      submissions,
      queries: await surveyQueries(id),
      enumerators: {
        ...names,
        [MEMBER_SOURCE]: tr("Import (sauvegarde)", "Import (backup)"),
        [PUBLIC_SOURCE]: tr("Lien public", "Public link"),
      },
      ...(supervisorOf && Object.keys(supervisorOf).length ? { supervisorOf } : {}),
      pseudonyms: {
        ...pseudonyms,
        [MEMBER_SOURCE]: tr("Import (sauvegarde)", "Import (backup)"),
        [PUBLIC_SOURCE]: tr("Lien public", "Public link"),
      },
    };
  }

  /**
   * Mode grand volume (ADR 0031) : synthèse de l'enquête lue sur `submission_stats`.
   * `null` si la base ne la connaît pas encore (avant la migration) : l'écran charge alors
   * toutes les fiches comme avant.
   */
  async function surveySummary(id: string) {
    const { data, error } = await supabase.rpc("survey_submission_summary", { p_survey: id });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") return { summary: null };
      throw error;
    }
    const summary = toSummary(data, MEMBER_SOURCE, PUBLIC_SOURCE);
    const ids = summary.byAgent.map((item) => item.enumeratorId).filter((value) => UUID_RE.test(value));
    const [loaded, names, pseudonyms, teams, queries] = await Promise.all([
      survey(id),
      agentNamesFor(ids),
      agentPseudonyms(),
      supabase.from("survey_assignments").select("agent_id, supervisor_id").eq("survey_id", id).not("supervisor_id", "is", null).limit(PAGE),
      surveyQueries(id),
    ]);
    const supervisorOf = teams.error
      ? undefined
      : Object.fromEntries(
          ((teams.data ?? []) as Array<{ agent_id: string; supervisor_id: string }>).map((row) => [row.agent_id, pseudonyms[row.supervisor_id] ?? row.supervisor_id]),
        );
    return {
      summary,
      survey: loaded,
      queries,
      enumerators: { ...names, [MEMBER_SOURCE]: tr("Import (sauvegarde)", "Import (backup)"), [PUBLIC_SOURCE]: tr("Lien public", "Public link") },
      ...(supervisorOf && Object.keys(supervisorOf).length ? { supervisorOf } : {}),
      pseudonyms: { ...pseudonyms, [MEMBER_SOURCE]: tr("Import (sauvegarde)", "Import (backup)"), [PUBLIC_SOURCE]: tr("Lien public", "Public link") },
    };
  }

  /** Une page de fiches, plus récentes d'abord, filtrée par la base (index dédiés). */
  async function surveyRecords(id: string, query: string): Promise<RecordsPage & { enumerators: Record<string, string> }> {
    const { filter, before, limit } = parseRecordsQuery(query);
    const zoned = !filter.zone && !filter.sample ? await zoneColumnKnown() : true;
    let request = supabase.from("submissions").select(`${zoned ? SUBMISSION_COLUMNS : BASE_COLUMNS}, seq`).eq("survey_id", id);
    if (filter.agent === PUBLIC_SOURCE) request = request.is("agent_id", null).eq("source", "public");
    else if (filter.agent === MEMBER_SOURCE) request = request.is("agent_id", null).eq("source", "member");
    else if (filter.agent) request = request.eq("agent_id", filter.agent);
    if (filter.status === "review") request = request.eq("status", "review");
    if (filter.status === "revised") request = request.gt("revision", 1);
    // Zone (ADR 0032) : la zone et ses sous-zones (chemin déjà vérifié : lettres, chiffres, « . », « - », « / »).
    if (filter.zone) request = request.or(`zone_path.eq.${filter.zone},zone_path.like.${filter.zone}/*`);
    if (filter.sample) request = request.lt("sample_bucket", filter.sample);
    if (before !== undefined) request = request.lt("seq", before);
    const rows = check(await request.order("seq", { ascending: false }).limit(limit).returns<Array<SubmissionRow & { seq: number }>>());
    const ids = [...new Set(rows.map((row) => row.agent_id).filter((value): value is string => Boolean(value)))];
    return {
      submissions: rows.map(toSubmission),
      ...(rows.length === limit ? { next: rows[rows.length - 1].seq } : {}),
      enumerators: await agentNamesFor(ids),
    };
  }

  /** Import complet terminé : `submissionId` est la dernière fiche reprise. Base pas encore à jour : rien. */
  async function markImported(id: string, body: { submissionId?: string }) {
    const result = await supabase.rpc("mark_survey_imported", { p_survey: id, p_submission: body.submissionId });
    if (result.error?.code === "PGRST202") return { ok: false };
    check(result);
    return { ok: true };
  }

  // ---------------------------------------------------------------- recensement (ADR 0032)
  const censusMissing = (error: { code?: string } | null) => error?.code === "PGRST202" || error?.code === "42883";

  /** Couverture d'un niveau (premier niveau si `parent` est vide). */
  async function zoneCoverage(surveyId: string, query: string) {
    await survey(surveyId);
    const parent = new URLSearchParams(query).get("parent") || null;
    const result = await supabase.rpc("zone_coverage", { p_survey: surveyId, p_parent: parent });
    if (censusMissing(result.error)) throw new ApiError("census_unavailable", 501);
    return { coverage: toCoverage(check(result) as Parameters<typeof toCoverage>[0]) };
  }

  /** Import des zones par lots (5 000 lignes par appel). */
  async function importZones(surveyId: string, body: { levels?: string[]; rows?: ZoneRow[] }) {
    await survey(surveyId);
    const rows = body.rows ?? [];
    let last: { zones: number; created: number } = { zones: 0, created: 0 };
    let created = 0;
    for (let start = 0; start < Math.max(rows.length, 1); start += ZONES_BATCH) {
      const result = await supabase.rpc("import_geo_zones", { p_project: projectId, p_levels: body.levels ?? [], p_rows: rows.slice(start, start + ZONES_BATCH) });
      if (censusMissing(result.error)) throw new ApiError("census_unavailable", 501);
      last = check(result) as typeof last;
      created += Number(last.created);
    }
    return { zones: Number(last.zones), created };
  }

  async function clearZones(surveyId: string) {
    await survey(surveyId);
    check(await supabase.rpc("clear_geo_zones", { p_project: projectId }));
    return { ok: true };
  }

  /** Zones confiées, et personnes de terrain de l'enquête. */
  async function zoneAssignments(surveyId: string) {
    await survey(surveyId);
    type Row = { zone_id: string; agent_id: string; geo_zones: { path: string; name: string } };
    const [assigned, members] = await Promise.all([
      supabase.from("survey_zone_assignments").select("zone_id, agent_id, geo_zones!inner(path, name)").eq("survey_id", surveyId).returns<Row[]>(),
      supabase
        .from("survey_assignments")
        .select("agent_id, field_agents!inner(display_name, revoked_at)")
        .eq("survey_id", surveyId)
        .returns<Array<{ agent_id: string; field_agents: { display_name: string; revoked_at: string | null } }>>(),
    ]);
    if (assigned.error?.code === "42P01" || assigned.error?.code === "PGRST205") throw new ApiError("census_unavailable", 501);
    return {
      assignments: check(assigned).map((row) => ({ zoneId: row.zone_id, agentId: row.agent_id, path: row.geo_zones.path, name: row.geo_zones.name })),
      agents: check(members)
        .filter((row) => !row.field_agents.revoked_at)
        .map((row) => ({ id: row.agent_id, name: row.field_agents.display_name }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async function setZoneAssignment(surveyId: string, body: { zoneId?: string; agentId?: string; assigned?: boolean }) {
    check(await supabase.rpc("set_zone_assignment", { p_survey: surveyId, p_zone: body.zoneId, p_agent: body.agentId, p_assigned: body.assigned !== false }));
    return zoneAssignments(surveyId);
  }

  /** Doublons de ménages d'une zone (ou de l'enquête si elle n'est pas trop grande). */
  async function householdDuplicates(surveyId: string, query: string) {
    await survey(surveyId);
    const params = new URLSearchParams(query);
    const meters = Number(params.get("meters") || 15);
    const keys = (params.get("keys") ?? "").split(",").filter(Boolean).slice(0, 5);
    const result = await supabase.rpc("household_duplicates", {
      p_survey: surveyId,
      p_zone: params.get("zone") || null,
      p_gps: params.get("gps") || null,
      p_keys: keys,
      p_meters: Number.isInteger(meters) ? meters : 15,
      p_limit: 500,
    });
    if (censusMissing(result.error)) throw new ApiError("census_unavailable", 501);
    if (result.error?.code === "54000") throw new ApiError("census_zone_required", 400);
    type Row = { a_id: string; b_id: string; reason: "gps" | "keys"; distance_m: number | null; zone_path: string | null; a_agent: string | null; b_agent: string | null; a_received_at: string; b_received_at: string };
    const rows = check(result) as Row[];
    const ids = [...new Set(rows.flatMap((row) => [row.a_agent, row.b_agent]).filter((value): value is string => Boolean(value)))];
    return {
      pairs: rows.map((row) => ({
        a: row.a_id,
        b: row.b_id,
        reason: row.reason,
        ...(row.distance_m !== null ? { distance: Number(row.distance_m) } : {}),
        ...(row.zone_path ? { zonePath: row.zone_path } : {}),
        aAgent: row.a_agent ?? undefined,
        bAgent: row.b_agent ?? undefined,
        aReceivedAt: row.a_received_at,
        bReceivedAt: row.b_received_at,
      })),
      enumerators: await agentNamesFor(ids),
    };
  }

  /** La base connaît-elle la zone des fiches (migration du recensement) ? Vérifié une fois. */
  let zoneColumn: Promise<boolean> | undefined;
  function zoneColumnKnown() {
    zoneColumn ??= Promise.resolve(supabase.from("submissions").select("zone_path").limit(0)).then((result) => !missingColumn(result.error));
    return zoneColumn;
  }

  /** Noms de quelques personnes de terrain (par paquets : l'URL reste courte). */
  async function agentNamesFor(ids: string[]): Promise<Record<string, string>> {
    const names: Record<string, string> = {};
    for (let start = 0; start < ids.length; start += 150) {
      const rows = check(
        await supabase
          .from("field_agents")
          .select("id, display_name")
          .in("id", ids.slice(start, start + 150))
          .returns<{ id: string; display_name: string }[]>(),
      );
      for (const row of rows) names[row.id] = row.display_name;
    }
    return names;
  }

  /** Demandes de correction de l'enquête ; `undefined` si la base ne les connaît pas encore. */
  async function surveyQueries(id: string): Promise<SubmissionQuery[] | undefined> {
    type Row = {
      id: string;
      submission_id: string;
      fields: string[];
      message: string;
      agent_id: string | null;
      status: SubmissionQuery["status"];
      corrections: SubmissionQuery["corrections"];
      response_note: string;
      answered_by: string | null;
      answered_at: string | null;
      created_at: string;
      updated_at: string;
      resolved_at: string | null;
    };
    const result = await supabase
      .from("submission_queries")
      .select("id, submission_id, fields, message, agent_id, status, corrections, response_note, answered_by, answered_at, created_at, updated_at, resolved_at")
      .eq("survey_id", id)
      .order("created_at", { ascending: true })
      .returns<Row[]>();
    if (result.error && (result.error.code === "PGRST205" || result.error.code === "42P01")) return undefined;
    return check(result).map((row) => ({
      id: row.id,
      submissionId: row.submission_id,
      fields: row.fields,
      message: row.message,
      agentId: row.agent_id,
      status: row.status,
      corrections: row.corrections,
      responseNote: row.response_note,
      answeredBy: row.answered_by,
      answeredAt: row.answered_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      resolvedAt: row.resolved_at,
    }));
  }

  async function createQuery(body: { submissionId?: string; fields?: string[]; message?: string; agentId?: string | null }) {
    const result = await supabase.rpc("create_submission_query", {
      p_submission: body.submissionId,
      p_fields: body.fields ?? [],
      p_message: body.message ?? "",
      p_agent: body.agentId || null,
    });
    if (result.error?.code === "PGRST202") throw new ApiError("queries_unavailable", 501);
    return { id: check(result) as string };
  }

  async function updateQuery(id: string, body: { action?: string; agentId?: string | null; message?: string | null }) {
    const result = await supabase.rpc("update_submission_query", {
      p_query: id,
      p_action: body.action ?? "",
      p_agent: body.agentId || null,
      p_message: body.message || null,
    });
    if (result.error?.code === "PGRST202") throw new ApiError("queries_unavailable", 501);
    return { status: check(result) as string };
  }

  async function enumerator(id: string) {
    const row = check(await agentsQuery(undefined, id))[0];
    if (!row) throw new ApiError("not_found", 404);
    return enumeratorFromRow(row);
  }

  async function listEnumerators() {
    const rows = check(await agentsQuery("enumerator"));
    return { enumerators: rows.map(enumeratorFromRow) };
  }

  /** Superviseurs de l'organisation ; `surveyIds` : les enquêtes qu'ils encadrent. */
  async function listSupervisors() {
    type Row = Omit<AgentRow, "survey_assignments"> & { survey_supervisors: { survey_id: string }[] };
    const org = await projectOrg();
    const rows = check(
      await supabase
        .from("field_agents")
        .select(`${AGENT_BASE}, survey_supervisors(survey_id)`)
        .eq("org_id", org)
        .eq("role", "supervisor")
        .order("created_at", { ascending: true })
        .returns<Row[]>(),
    );
    return { supervisors: rows.map((row) => enumeratorFromRow({ ...row, survey_assignments: row.survey_supervisors })) };
  }

  async function createSupervisor(body: { name?: string; phone?: string }) {
    const name = (body.name ?? "").trim().slice(0, 120);
    if (!name) throw new ApiError("missing_name", 400);
    const created = check(
      await supabase
        .rpc("create_field_agent", {
          p_project: projectId,
          p_display_name: name,
          p_role: "supervisor",
          p_phone: body.phone?.trim().slice(0, 40) || null,
        })
        .single<{ agent_id: string; access_code: string }>(),
    );
    const { supervisors } = await listSupervisors();
    return { enumerator: supervisors.find((item) => item.id === created.agent_id)!, code: created.access_code };
  }

  /** Équipes d'une enquête : superviseurs, rattachement des enquêteurs, fiches reçues. */
  async function surveyTeams(surveyId: string): Promise<SurveyTeams> {
    await survey(surveyId);
    type SupRow = { agent_id: string; quota?: number | null; field_agents: { display_name: string; pseudonym: string | null; revoked_at: string | null } };
    const [sups, members, progress] = await Promise.all([
      supabase
        .from("survey_supervisors")
        .select("agent_id, quota, field_agents!inner(display_name, pseudonym, revoked_at)")
        .eq("survey_id", surveyId)
        .order("assigned_at", { ascending: true })
        .returns<SupRow[]>(),
      supabase
        .from("survey_assignments")
        .select("agent_id, supervisor_id, quota")
        .eq("survey_id", surveyId)
        .returns<{ agent_id: string; supervisor_id: string | null; quota?: number | null }[]>(),
      supabase.rpc("survey_team_progress", { p_survey: surveyId }),
    ]);
    if (sups.error?.code === "42P01" || progress.error?.code === "PGRST202") throw new ApiError("teams_unavailable", 501);
    return {
      supervisors: check(sups).map((row) => ({
        id: row.agent_id,
        name: row.field_agents.display_name,
        pseudonym: row.field_agents.pseudonym ?? undefined,
        active: !row.field_agents.revoked_at,
        ...(row.quota ? { quota: row.quota } : {}),
      })),
      members: check(members).map((row) => ({ agentId: row.agent_id, supervisorId: row.supervisor_id, ...(row.quota ? { quota: row.quota } : {}) })),
      progress: Object.fromEntries(
        ((check(progress) ?? []) as Array<{ agent_id: string; submissions: number; review: number; last_received_at: string | null }>).map((row) => [
          row.agent_id,
          { submissions: Number(row.submissions), review: Number(row.review), lastReceivedAt: row.last_received_at ?? undefined },
        ]),
      ),
    };
  }

  /**
   * Composer les équipes : ajouter / retirer un superviseur de l'enquête, placer un
   * enquêteur dans une équipe (il reçoit l'enquête s'il ne l'avait pas) ou l'en sortir.
   */
  async function updateTeams(surveyId: string, body: { action?: string; supervisorId?: string; enumeratorId?: string; agentId?: string; quota?: number | null }) {
    const target = await survey(surveyId);
    const org = await projectOrg();
    if (body.action === "set_quota" && body.agentId) {
      // Quota d'un superviseur (toute son équipe) ou d'un enquêteur ; null = aucun (ADR 0030).
      const quota = typeof body.quota === "number" && Number.isInteger(body.quota) ? body.quota : null;
      check(await supabase.rpc("set_field_quota", { p_survey: target.id, p_agent: body.agentId, p_quota: quota }));
    } else if (body.action === "add_supervisor" && body.supervisorId) {
      check(await supabase.from("survey_supervisors").insert({ org_id: org, survey_id: target.id, agent_id: body.supervisorId }));
    } else if (body.action === "remove_supervisor" && body.supervisorId) {
      check(await supabase.from("survey_supervisors").delete().eq("survey_id", target.id).eq("agent_id", body.supervisorId));
    } else if (body.action === "set_team" && body.enumeratorId) {
      const supervisorId = body.supervisorId || null;
      const updated = check(
        await supabase
          .from("survey_assignments")
          .update({ supervisor_id: supervisorId })
          .eq("survey_id", target.id)
          .eq("agent_id", body.enumeratorId)
          .select("agent_id"),
      ) as unknown[];
      if (!updated.length) {
        check(await supabase.from("survey_assignments").insert({ org_id: org, survey_id: target.id, agent_id: body.enumeratorId, supervisor_id: supervisorId }));
      }
    } else {
      throw new ApiError("bad_action", 400);
    }
    return surveyTeams(target.id);
  }

  /** Attribue / retire des enquêtes : seulement des enquêtes du projet. */
  async function setAssignments(agentId: string, wanted: string[], current: string[]) {
    const { surveys } = await listSurveys();
    const known = new Set(surveys.map((item) => item.id));
    const target = new Set(wanted.filter((id) => known.has(id)));
    const add = [...target].filter((id) => !current.includes(id));
    // Seulement les enquêtes de ce projet : celles des autres projets de l'organisation restent.
    const remove = current.filter((id) => known.has(id) && !target.has(id));
    if (add.length) {
      const org = await projectOrg();
      check(await supabase.from("survey_assignments").insert(add.map((survey_id) => ({ org_id: org, survey_id, agent_id: agentId }))));
    }
    if (remove.length) check(await supabase.from("survey_assignments").delete().eq("agent_id", agentId).in("survey_id", remove));
  }

  async function createEnumerator(body: { name?: string; phone?: string; surveyIds?: string[] }) {
    const name = (body.name ?? "").trim().slice(0, 120);
    if (!name) throw new ApiError("missing_name", 400);
    const created = check(
      await supabase
        .rpc("create_field_agent", { p_project: projectId, p_display_name: name, p_phone: body.phone?.trim().slice(0, 40) || null })
        .single<{ agent_id: string; access_code: string }>(),
    );
    // Sans liste : toutes les enquêtes non fermées du projet (comme le serveur local).
    const wanted = body.surveyIds ?? (await listSurveys()).surveys.filter((item) => item.status !== "closed").map((item) => item.id);
    if (wanted.length) await setAssignments(created.agent_id, wanted, []);
    return { enumerator: await enumerator(created.agent_id), code: created.access_code };
  }

  async function updateEnumerator(
    id: string,
    patch: { name?: string; phone?: string; surveyIds?: string[]; active?: boolean; newCode?: boolean; supervisorId?: string | null },
  ) {
    const before = await enumerator(id);
    let code: string | undefined;
    const changes: Record<string, unknown> = {};
    if (typeof patch.name === "string" && patch.name.trim()) changes.display_name = patch.name.trim().slice(0, 120);
    if (typeof patch.phone === "string") changes.phone = patch.phone.trim().slice(0, 40) || null;
    // Équipe d'organisation : la base l'applique aux enquêtes non clôturées du superviseur.
    if (patch.supervisorId !== undefined) changes.supervisor_id = patch.supervisorId || null;
    if (Object.keys(changes).length) check(await supabase.from("field_agents").update(changes).eq("id", id));
    if (patch.active === false && before.active) {
      check(await supabase.rpc("revoke_field_agent", { p_agent: id }));
    }
    // Rendre l'accès = nouveau code (l'ancien a été effacé au retrait, par sécurité).
    if (patch.newCode || (patch.active === true && !before.active)) {
      code = check(await supabase.rpc("renew_field_agent_code", { p_agent: id })) as unknown as string;
    }
    if (Array.isArray(patch.surveyIds)) await setAssignments(id, patch.surveyIds, before.surveyIds);
    return { enumerator: await enumerator(id), code };
  }

  /** Signalements du terrain d'une enquête (ADR 0022), avec le nom de qui les a envoyés. */
  async function surveyReports(surveyId: string): Promise<{ reports: SurveyFieldReport[] }> {
    await survey(surveyId);
    type Row = {
      id: string;
      agent_id: string;
      supervisor_id: string | null;
      kind: string;
      message: string;
      status: "open" | "seen" | "resolved";
      handled_note: string;
      handled_at: string | null;
      handled_by_agent: string | null;
      created_at: string;
    };
    const result = await supabase
      .from("field_reports")
      .select("id, agent_id, supervisor_id, kind, message, status, handled_note, handled_at, handled_by_agent, created_at")
      .eq("survey_id", surveyId)
      .order("created_at", { ascending: false })
      .limit(500)
      .returns<Row[]>();
    if (result.error?.code === "42P01" || result.error?.code === "PGRST205") throw new ApiError("reports_unavailable", 501);
    const rows = check(result);
    const ids = [...new Set(rows.flatMap((row) => [row.agent_id, row.supervisor_id, row.handled_by_agent]).filter((id): id is string => !!id))];
    const agents = ids.length
      ? check(await supabase.from("field_agents").select("id, display_name, pseudonym").in("id", ids).returns<{ id: string; display_name: string; pseudonym: string | null }[]>())
      : [];
    const name = new Map(agents.map((agent) => [agent.id, agent]));
    return {
      reports: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        message: row.message,
        status: row.status,
        note: row.handled_note,
        createdAt: row.created_at,
        handledAt: row.handled_at ?? undefined,
        agentName: name.get(row.agent_id)?.display_name ?? "?",
        agentPseudonym: name.get(row.agent_id)?.pseudonym ?? undefined,
        supervisorName: row.supervisor_id ? name.get(row.supervisor_id)?.display_name : undefined,
        handledBySupervisor: row.handled_by_agent ? name.get(row.handled_by_agent)?.display_name : undefined,
      })),
    };
  }

  async function handleReport(surveyId: string, body: { id?: string; status?: string; note?: string }) {
    if (!body.id || !UUID_RE.test(body.id)) throw new ApiError("not_found", 404);
    check(await supabase.rpc("handle_field_report", { p_report: body.id, p_status: body.status ?? "", p_note: body.note ?? "" }));
    return surveyReports(surveyId);
  }

  /**
   * Import d'une sauvegarde de téléphone : mêmes contrôles qu'un envoi (empreinte
   * vérifiée par la base). Les fiches déjà reçues sont reconnues ici, avant l'envoi.
   */
  async function importBackup(backup: unknown) {
    const data = backup as { kind?: unknown; enumerator?: { id?: unknown; name?: unknown } | null; records?: unknown };
    if (!data || data.kind !== "dataclira-collect-backup" || !Array.isArray(data.records)) throw new ApiError("bad_backup", 400);
    const enumeratorId = typeof data.enumerator?.id === "string" ? data.enumerator.id : "";
    if (!UUID_RE.test(enumeratorId)) throw new ApiError("unknown_enumerator", 404);
    const agent = check(
      await supabase.from("field_agents").select("id, display_name").eq("id", enumeratorId).eq("org_id", await projectOrg()).maybeSingle<{ id: string; display_name: string }>(),
    );
    if (!agent) throw new ApiError("unknown_enumerator", 404);

    type BackupRecord = OutgoingSubmission & { status?: string; enumeratorId?: string };
    const records = (data.records as BackupRecord[]).filter((record) => record && typeof record === "object");
    const own = records.filter((record) => !record.enumeratorId || record.enumeratorId === agent.id);
    const finished = own.filter((record) => record.status !== "draft" && typeof record.checksum === "string" && UUID_RE.test(record.id ?? ""));
    const result = { enumerator: agent.display_name, stored: 0, duplicate: 0, review: 0, rejected: [] as Array<{ id: string; reason: string }>, drafts: own.length - finished.length };

    // Déjà reçues (le plus souvent par le téléphone lui-même) : même empreinte = doublon.
    const known = new Map<string, string>();
    for (let start = 0; start < finished.length; start += 100) {
      const ids = finished.slice(start, start + 100).map((record) => record.id);
      const rows = check(await supabase.from("submissions").select("id, checksum").in("id", ids).returns<{ id: string; checksum: string }[]>());
      for (const row of rows) known.set(row.id, row.checksum);
    }
    const fresh: BackupRecord[] = [];
    for (const record of finished) {
      const existing = known.get(record.id);
      if (existing === undefined) fresh.push(record);
      else if (existing === record.checksum) result.duplicate += 1;
      else result.rejected.push({ id: record.id, reason: "conflict" });
    }
    for (let start = 0; start < fresh.length; start += MAX_BATCH) {
      const batch = fresh.slice(start, start + MAX_BATCH).map((record) => submissionElement(record, record.checksum));
      const acks = check(await supabase.rpc("receive_submissions", { p_batch: batch })) as Array<{ id: string; status: string; reason?: string }>;
      for (const ack of acks) {
        if (ack.status === "rejected") result.rejected.push({ id: ack.id, reason: ack.reason ?? "rejected" });
        else if (ack.status === "stored" || ack.status === "duplicate" || ack.status === "review") result[ack.status] += 1;
      }
    }
    return result;
  }

  // ---------------------------------------------------------------- suivi de patients (ADR 0035)
  const followUpMissing = (error: { code?: string } | null) =>
    error?.code === "PGRST202" || error?.code === "42883" || error?.code === "42703" || error?.code === "PGRST204" || error?.code === "PGRST205" || error?.code === "42P01";

  async function followUpAgents(surveyId: string) {
    const members = await supabase
      .from("survey_assignments")
      .select("agent_id, field_agents!inner(display_name, revoked_at)")
      .eq("survey_id", surveyId)
      .returns<Array<{ agent_id: string; field_agents: { display_name: string; revoked_at: string | null } }>>();
    return check(members)
      .filter((row) => !row.field_agents.revoked_at)
      .map((row) => ({ id: row.agent_id, name: row.field_agents.display_name }))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  }

  /** Réglages, dossiers (avec première et dernière valeur suivie) et personnes de terrain. */
  async function followUp(surveyId: string): Promise<FollowUpData> {
    await survey(surveyId);
    const settings = await supabase.from("surveys").select("follow_up, follow_up_days, follow_up_keys").eq("id", surveyId).single();
    if (followUpMissing(settings.error)) throw new ApiError("follow_up_unavailable", 501);
    const row = check(settings) as { follow_up: boolean; follow_up_days: number | null; follow_up_keys: string[] };
    type Row = {
      case_id: string;
      code: string;
      label: string;
      attributes: Record<string, string>;
      agent_id: string | null;
      status: "active" | "closed";
      enrolled_on: string | null;
      created_at: string;
      visits: number;
      last_visit: string | null;
      first_values: Record<string, unknown>;
      last_values: Record<string, unknown>;
    };
    const [overview, agents] = await Promise.all([supabase.rpc("follow_up_overview", { p_survey: surveyId }), followUpAgents(surveyId)]);
    if (followUpMissing(overview.error)) throw new ApiError("follow_up_unavailable", 501);
    const cases = (check(overview) as Row[]).map(
      (item): FollowUpCase => ({
        id: item.case_id,
        code: item.code,
        label: item.label,
        attributes: item.attributes ?? {},
        agentId: item.agent_id,
        status: item.status,
        enrolledOn: item.enrolled_on,
        createdAt: item.created_at,
        visits: item.visits,
        lastVisit: item.last_visit,
        firstValues: item.first_values ?? {},
        lastValues: item.last_values ?? {},
      }),
    );
    return { settings: { enabled: row.follow_up, days: row.follow_up_days, keys: row.follow_up_keys ?? [] }, cases, agents };
  }

  async function followUpSeries(surveyId: string) {
    await survey(surveyId);
    const result = await supabase.rpc("follow_up_series", { p_survey: surveyId });
    if (followUpMissing(result.error)) throw new ApiError("follow_up_unavailable", 501);
    const rows = check(result) as Array<{ case_id: string; visit_date: string; values: Record<string, unknown> }>;
    return { points: rows.map((item) => ({ caseId: item.case_id, date: item.visit_date, values: item.values ?? {} })) };
  }

  async function caseTimeline(caseId: string): Promise<{ visits: FollowUpVisit[] }> {
    const result = await supabase.rpc("case_timeline", { p_case: caseId });
    if (followUpMissing(result.error)) throw new ApiError("follow_up_unavailable", 501);
    type Row = { visit_date: string; source: "import" | "field"; submission_id: string | null; agent_id: string | null; status: string | null; values: Record<string, unknown> };
    return {
      visits: (check(result) as Row[]).map((item) => ({
        date: item.visit_date,
        source: item.source,
        submissionId: item.submission_id,
        agentId: item.agent_id,
        review: item.status === "review",
        values: item.values ?? {},
      })),
    };
  }

  type FollowUpBody = {
    action?: "settings" | "import" | "agent" | "status" | "delete";
    enabled?: boolean;
    days?: number | null;
    keys?: string[];
    cases?: CaseRow[];
    visits?: VisitRow[];
    caseId?: string;
    agentId?: string | null;
    status?: "active" | "closed";
  };

  async function updateFollowUp(surveyId: string, body: FollowUpBody) {
    await survey(surveyId);
    const run = async (result: { data: unknown; error: PostgrestError | null }) => {
      if (followUpMissing(result.error)) throw new ApiError("follow_up_unavailable", 501);
      if (result.error?.code === "55000") throw new ApiError("case_in_use", 409);
      if (result.error?.code === "22023" || result.error?.code === "P0002" || result.error?.code === "23514" || result.error?.code === "22007" || result.error?.code === "22008")
        throw new ApiError("follow_up_invalid", 422, result.error.message);
      return check(result);
    };
    if (body.action === "settings") {
      await run(await supabase.rpc("set_follow_up", { p_survey: surveyId, p_enabled: body.enabled !== false, p_days: body.days || null, p_keys: body.keys ?? [] }));
    } else if (body.action === "import") {
      const cases = body.cases ?? [];
      const visits = body.visits ?? [];
      const outcome = { created: 0, updated: 0, visitsAdded: 0, unknown: [] as string[] };
      for (let start = 0; start < cases.length; start += FOLLOW_UP_BATCH) {
        const done = (await run(await supabase.rpc("import_follow_up_cases", { p_survey: surveyId, p_rows: cases.slice(start, start + FOLLOW_UP_BATCH) }))) as { created: number; updated: number };
        outcome.created += Number(done.created);
        outcome.updated += Number(done.updated);
      }
      for (let start = 0; start < visits.length; start += FOLLOW_UP_BATCH) {
        const done = (await run(await supabase.rpc("import_case_visits", { p_survey: surveyId, p_rows: visits.slice(start, start + FOLLOW_UP_BATCH) }))) as { added: number; unknown: string[] };
        outcome.visitsAdded += Number(done.added);
        outcome.unknown.push(...(done.unknown ?? []));
      }
      return { ...(await followUp(surveyId)), outcome };
    } else if (body.action === "agent") {
      await run(await supabase.rpc("set_case_agent", { p_case: body.caseId, p_agent: body.agentId || null }));
    } else if (body.action === "status") {
      await run(await supabase.rpc("set_case_status", { p_case: body.caseId, p_status: body.status }));
    } else if (body.action === "delete") {
      await run(await supabase.rpc("delete_follow_up_case", { p_case: body.caseId }));
    } else {
      throw new ApiError("not_found", 404);
    }
    return followUp(surveyId);
  }

  /** Même contrat que `adminApi` (serveur local). */
  return async function call<T>(path: string, init: AdminInit = {}): Promise<T> {
    const method = (init.method ?? (init.body ? "POST" : "GET")).toUpperCase();
    const body = (init.body ?? {}) as Record<string, never>;
    const [route, query = ""] = path.split("?");
    const parts = route.split("/").filter(Boolean);
    let result: unknown;
    try {
      if (parts[0] === "surveys" && parts.length === 1) {
        result = method === "GET" ? await listSurveys() : await createSurvey(body);
      } else if (parts[0] === "surveys" && parts.length === 2) {
        result = method === "GET" ? { survey: await survey(parts[1]) } : await updateSurvey(parts[1], body);
      } else if (parts[0] === "surveys" && parts[2] === "publish") {
        result = await publish(parts[1]);
      } else if (parts[0] === "surveys" && parts[2] === "imported") {
        result = await markImported(parts[1], body);
      } else if (parts[0] === "surveys" && parts[2] === "teams") {
        result = method === "GET" ? await surveyTeams(parts[1]) : await updateTeams(parts[1], body);
      } else if (parts[0] === "surveys" && parts[2] === "reports") {
        result = method === "GET" ? await surveyReports(parts[1]) : await handleReport(parts[1], body);
      } else if (parts[0] === "supervisors" && parts.length === 1) {
        result = method === "GET" ? await listSupervisors() : await createSupervisor(body);
      } else if (parts[0] === "supervisors" && parts.length === 2) {
        const { code } = await updateEnumerator(parts[1], { ...(body as object), surveyIds: undefined, supervisorId: undefined });
        result = { enumerator: (await listSupervisors()).supervisors.find((item) => item.id === parts[1]), code };
      } else if (parts[0] === "surveys" && parts[2] === "submissions") {
        result = await surveyData(parts[1]);
      } else if (parts[0] === "surveys" && parts[2] === "summary") {
        result = await surveySummary(parts[1]);
      } else if (parts[0] === "surveys" && parts[2] === "records") {
        result = await surveyRecords(parts[1], query);
      } else if (parts[0] === "surveys" && parts[2] === "zones" && parts[3] === "assignments") {
        result = method === "GET" ? await zoneAssignments(parts[1]) : await setZoneAssignment(parts[1], body);
      } else if (parts[0] === "surveys" && parts[2] === "zones" && parts[3] === "duplicates") {
        result = await householdDuplicates(parts[1], query);
      } else if (parts[0] === "surveys" && parts[2] === "zones") {
        result = method === "GET" ? await zoneCoverage(parts[1], query) : method === "DELETE" ? await clearZones(parts[1]) : await importZones(parts[1], body);
      } else if (parts[0] === "surveys" && parts[2] === "follow-up" && parts[3] === "series") {
        result = await followUpSeries(parts[1]);
      } else if (parts[0] === "surveys" && parts[2] === "follow-up" && parts[3] === "cases" && parts[4]) {
        result = await caseTimeline(parts[4]);
      } else if (parts[0] === "surveys" && parts[2] === "follow-up") {
        result = method === "GET" ? await followUp(parts[1]) : await updateFollowUp(parts[1], body as FollowUpBody);
      } else if (parts[0] === "enumerators" && parts.length === 1) {
        result = method === "GET" ? await listEnumerators() : await createEnumerator(body);
      } else if (parts[0] === "enumerators" && parts.length === 2) {
        result = await updateEnumerator(parts[1], body);
      } else if (parts[0] === "queries" && parts.length === 1) {
        result = await createQuery(body);
      } else if (parts[0] === "queries" && parts.length === 2) {
        result = await updateQuery(parts[1], body);
      } else if (parts[0] === "backup") {
        result = await importBackup(init.body);
      } else {
        throw new ApiError("not_found", 404);
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw toApiError(error as Error);
    }
    return result as T;
  };
}

export type CloudAdmin = ReturnType<typeof createCloudAdmin>;
