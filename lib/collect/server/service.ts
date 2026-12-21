/**
 * Règles métier de la collecte (sans HTTP : testables directement).
 *
 * Principe : une fiche venue du terrain n'est jamais perdue. Une fiche qui ne passe pas
 * les contrôles (version retirée, réponse hors bornes, enquête fermée entre-temps…) est
 * gardée « à vérifier ». Seules les fiches altérées en route (empreinte fausse), d'un
 * enquêteur non autorisé ou en conflit sont refusées — et restent alors sur le téléphone.
 */
import { randomUUID } from "node:crypto";
import {
  checkForm,
  checkSubmission,
  formSignature,
  submissionChecksum,
  UUID_RE,
  type FormProblem,
  type SurveyForm,
} from "@/lib/collect/form";
import type {
  AssignedForm,
  EnumeratorInfo,
  OutgoingSubmission,
  Submission,
  SubmissionAck,
  Survey,
  SurveyStatus,
} from "@/lib/collect/types";
import { codeLookup, hashPassword, newAccessCode, normaliseCode } from "@/lib/collect/server/auth";
import { getCollectStore, type EnumeratorRecord, type Organisation } from "@/lib/collect/server/store";
import { newPseudonym, withPseudonyms } from "@/lib/collect/pseudonym";

export class CollectError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(code);
  }
}

const now = () => new Date().toISOString();
const shortId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

export const MIN_PASSWORD = 10;

export async function setupOrganisation(input: { name: string; supervisorName: string; password: string }) {
  const store = getCollectStore();
  if (await store.getOrganisation()) throw new CollectError("already_configured", 409);
  if (input.password.length < MIN_PASSWORD) throw new CollectError("weak_password");
  if (!input.name.trim()) throw new CollectError("missing_name");
  const org: Organisation = {
    id: shortId("org"),
    name: input.name.trim().slice(0, 120),
    supervisorName: input.supervisorName.trim().slice(0, 120),
    passwordHash: await hashPassword(input.password),
    sessionVersion: 1,
    createdAt: now(),
  };
  await store.saveOrganisation(org);
  return org;
}

export async function changePassword(org: Organisation, password: string) {
  if (password.length < MIN_PASSWORD) throw new CollectError("weak_password");
  const next = { ...org, passwordHash: await hashPassword(password), sessionVersion: org.sessionVersion + 1 };
  await getCollectStore().saveOrganisation(next);
  return next;
}

// ——— Enquêtes

export async function surveySummaries() {
  const store = getCollectStore();
  const surveys = await store.listSurveys();
  return Promise.all(
    surveys.map(async (survey) => ({
      id: survey.id,
      title: survey.title,
      description: survey.description,
      status: survey.status,
      version: survey.versions.at(-1)?.version ?? 0,
      questions: survey.draft.questions.length,
      submissions: await store.countSubmissions(survey.id),
      updatedAt: survey.updatedAt,
      hasDraftChanges: draftChanged(survey),
    })),
  );
}

export function draftChanged(survey: Survey) {
  const latest = survey.versions.at(-1);
  return !latest || formSignature(latest.form) !== formSignature(survey.draft);
}

export async function createSurvey(input: { title: string; description?: string; draft?: SurveyForm }) {
  if (!input.title.trim()) throw new CollectError("missing_title");
  const survey: Survey = {
    id: shortId("svy"),
    title: input.title.trim().slice(0, 200),
    description: (input.description ?? "").slice(0, 2000),
    status: "draft",
    draft: sanitiseForm(input.draft ?? { questions: [] }),
    versions: [],
    createdAt: now(),
    updatedAt: now(),
  };
  await getCollectStore().saveSurvey(survey);
  return survey;
}

export async function requireSurvey(id: string) {
  const survey = await getCollectStore().getSurvey(id);
  if (!survey) throw new CollectError("not_found", 404);
  return survey;
}

/** Garde seulement les champs connus, aux bonnes tailles (le questionnaire vient du navigateur). */
export function sanitiseForm(form: unknown): SurveyForm {
  const raw = (form as { questions?: unknown })?.questions;
  if (!Array.isArray(raw) || raw.length > 500) throw new CollectError("bad_form");
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const bound = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() ? value.slice(0, 20) : null;
  return {
    questions: raw.map((item) => {
      const q = item as Record<string, unknown>;
      const choices = Array.isArray(q.choices)
        ? q.choices.slice(0, 300).map((choice) => ({
            value: text((choice as Record<string, unknown>).value, 100),
            label: text((choice as Record<string, unknown>).label, 300),
          }))
        : undefined;
      const relevant = Array.isArray(q.relevant)
        ? q.relevant.slice(0, 10).map((condition) => {
            const c = condition as Record<string, unknown>;
            return { question: text(c.question, 64), op: text(c.op, 10) as never, value: c.value === undefined ? undefined : text(c.value, 100) };
          })
        : undefined;
      return {
        id: text(q.id, 64) || randomUUID(),
        name: text(q.name, 64),
        label: text(q.label, 500),
        hint: text(q.hint, 1000) || undefined,
        type: text(q.type, 20) as never,
        required: q.required === true,
        min: bound(q.min),
        max: bound(q.max),
        unit: text(q.unit, 30) || undefined,
        choices,
        relevant: relevant?.length ? relevant : undefined,
        role: (text(q.role, 20) || undefined) as never,
      };
    }),
  };
}

export async function updateSurvey(
  id: string,
  patch: { title?: string; description?: string; draft?: unknown; status?: SurveyStatus },
) {
  const survey = await requireSurvey(id);
  const next: Survey = { ...survey, updatedAt: now() };
  if (typeof patch.title === "string") {
    if (!patch.title.trim()) throw new CollectError("missing_title");
    next.title = patch.title.trim().slice(0, 200);
  }
  if (typeof patch.description === "string") next.description = patch.description.slice(0, 2000);
  if (patch.draft !== undefined) next.draft = sanitiseForm(patch.draft);
  if (patch.status) {
    if (!["draft", "open", "closed"].includes(patch.status)) throw new CollectError("bad_status");
    if (patch.status === "open" && !survey.versions.length) throw new CollectError("not_published");
    next.status = patch.status;
  }
  await getCollectStore().saveSurvey(next);
  return next;
}

/** Publie le brouillon comme nouvelle version (les versions publiées ne changent plus jamais). */
export async function publishSurvey(id: string): Promise<{ survey: Survey; problems: FormProblem[] }> {
  const survey = await requireSurvey(id);
  const problems = checkForm(survey.draft);
  if (problems.length) throw new CollectError("form_invalid", 422, problems);
  if (!draftChanged(survey)) throw new CollectError("nothing_to_publish", 409);
  const version = (survey.versions.at(-1)?.version ?? 0) + 1;
  const next: Survey = {
    ...survey,
    status: survey.status === "closed" ? "closed" : "open",
    versions: [...survey.versions, { version, publishedAt: now(), form: survey.draft }],
    updatedAt: now(),
  };
  await getCollectStore().saveSurvey(next);
  return { survey: next, problems: [] };
}

export async function surveyData(id: string) {
  const store = getCollectStore();
  const survey = await requireSurvey(id);
  const [submissions, enumerators] = await Promise.all([store.listSubmissions(id), enumeratorRecords()]);
  return {
    survey,
    submissions,
    enumerators: Object.fromEntries(enumerators.map((item) => [item.id, item.name])),
    // Repris dans les données importées à la place du nom (ADR 0017).
    pseudonyms: Object.fromEntries(enumerators.map((item) => [item.id, item.pseudonym!])),
  };
}

/** Enquêteurs, avec un pseudonyme donné une fois pour toutes à ceux d'avant les pseudonymes. */
async function enumeratorRecords(): Promise<EnumeratorRecord[]> {
  const store = getCollectStore();
  const { list, changed } = withPseudonyms(await store.listEnumerators());
  if (changed) await store.saveEnumerators(list);
  return list;
}

// ——— Enquêteurs

export function publicEnumerator(record: EnumeratorRecord): EnumeratorInfo {
  return {
    id: record.id,
    name: record.name,
    pseudonym: record.pseudonym,
    phone: record.phone,
    surveyIds: record.surveyIds,
    active: record.active,
    createdAt: record.createdAt,
    codeHint: record.codeHint,
    lastSeenAt: record.lastSeenAt,
  };
}

export async function listEnumerators() {
  return (await enumeratorRecords()).map(publicEnumerator);
}

/**
 * Crée un enquêteur ; le code d'accès est renvoyé UNE fois (jamais stocké en clair).
 * Sans `surveyIds`, il reçoit toutes les enquêtes non fermées (brouillons compris : elles
 * apparaîtront sur son téléphone dès leur publication).
 */
export async function createEnumerator(input: { name: string; phone?: string; surveyIds?: string[] }) {
  if (!input.name.trim()) throw new CollectError("missing_name");
  const store = getCollectStore();
  const list = await enumeratorRecords();
  if (list.length >= 2000) throw new CollectError("too_many", 409);
  const code = newAccessCode();
  const record: EnumeratorRecord = {
    id: shortId("enq"),
    name: input.name.trim().slice(0, 120),
    pseudonym: newPseudonym("enumerator", list.map((item) => item.pseudonym ?? "")),
    phone: input.phone?.trim().slice(0, 40) || undefined,
    surveyIds: input.surveyIds ? await validSurveyIds(input.surveyIds) : await openSurveyIds(),
    active: true,
    createdAt: now(),
    codeHint: normaliseCode(code).slice(-2),
    codeLookup: await codeLookup(code),
    tokenVersion: 1,
  };
  await store.saveEnumerators([...list, record]);
  return { enumerator: publicEnumerator(record), code };
}

async function openSurveyIds() {
  return (await getCollectStore().listSurveys()).filter((survey) => survey.status !== "closed").map((survey) => survey.id);
}

async function validSurveyIds(ids: string[]) {
  const known = new Set((await getCollectStore().listSurveys()).map((survey) => survey.id));
  return Array.from(new Set(ids.filter((id) => typeof id === "string" && known.has(id))));
}

export async function updateEnumerator(
  id: string,
  patch: { name?: string; phone?: string; surveyIds?: string[]; active?: boolean; newCode?: boolean },
) {
  const store = getCollectStore();
  const list = await store.listEnumerators();
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) throw new CollectError("not_found", 404);
  const record = { ...list[index] };
  let code: string | undefined;
  if (typeof patch.name === "string" && patch.name.trim()) record.name = patch.name.trim().slice(0, 120);
  if (typeof patch.phone === "string") record.phone = patch.phone.trim().slice(0, 40) || undefined;
  if (Array.isArray(patch.surveyIds)) record.surveyIds = await validSurveyIds(patch.surveyIds);
  if (typeof patch.active === "boolean" && patch.active !== record.active) {
    record.active = patch.active;
    // Retirer l'accès coupe immédiatement les téléphones déjà connectés.
    if (!patch.active) record.tokenVersion += 1;
  }
  if (patch.newCode) {
    code = newAccessCode();
    record.codeLookup = await codeLookup(code);
    record.codeHint = normaliseCode(code).slice(-2);
    record.tokenVersion += 1;
  }
  const next = [...list];
  next[index] = record;
  await store.saveEnumerators(next);
  return { enumerator: publicEnumerator(record), code };
}

export async function findEnumeratorByCode(code: string) {
  const normalised = normaliseCode(code);
  if (normalised.length !== 12) return null;
  const lookup = await codeLookup(normalised);
  return (await getCollectStore().listEnumerators()).find((item) => item.codeLookup === lookup && item.active) ?? null;
}

export async function touchEnumerator(id: string) {
  const store = getCollectStore();
  const list = await store.listEnumerators();
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) return;
  const last = list[index].lastSeenAt;
  // Une écriture par heure au plus (pas à chaque requête).
  if (last && Date.now() - Date.parse(last) < 3600_000) return;
  const next = [...list];
  next[index] = { ...list[index], lastSeenAt: now() };
  await store.saveEnumerators(next);
}

// ——— Côté terrain

export async function assignedForms(enumerator: EnumeratorRecord): Promise<AssignedForm[]> {
  const store = getCollectStore();
  const out: AssignedForm[] = [];
  for (const id of enumerator.surveyIds) {
    const survey = await store.getSurvey(id);
    const latest = survey?.versions.at(-1);
    if (!survey || !latest || survey.status === "draft") continue;
    out.push({
      surveyId: survey.id,
      title: survey.title,
      description: survey.description,
      version: latest.version,
      publishedAt: latest.publishedAt,
      form: latest.form,
      status: survey.status,
    });
  }
  return out;
}

export const MAX_BATCH = 50;

export async function receiveSubmissions(enumerator: EnumeratorRecord, batch: unknown): Promise<SubmissionAck[]> {
  if (!Array.isArray(batch) || batch.length > MAX_BATCH) throw new CollectError("bad_batch");
  const store = getCollectStore();
  const acks: SubmissionAck[] = [];
  const bySurvey = new Map<string, Array<{ submission: Submission; ack: SubmissionAck }>>();
  const surveys = new Map<string, Survey | null>();

  for (const item of batch as OutgoingSubmission[]) {
    const id = typeof item?.id === "string" ? item.id : "";
    if (!UUID_RE.test(id)) {
      acks.push({ id: id.slice(0, 64) || "?", status: "rejected", reason: "bad_id" });
      continue;
    }
    const surveyId = typeof item.surveyId === "string" ? item.surveyId : "";
    if (!enumerator.surveyIds.includes(surveyId)) {
      acks.push({ id, status: "rejected", reason: "not_assigned" });
      continue;
    }
    if (!surveys.has(surveyId)) surveys.set(surveyId, await store.getSurvey(surveyId));
    const survey = surveys.get(surveyId);
    if (!survey) {
      acks.push({ id, status: "rejected", reason: "unknown_survey" });
      continue;
    }
    const answers = item.answers && typeof item.answers === "object" && !Array.isArray(item.answers) ? item.answers : null;
    if (!answers || typeof item.version !== "number" || typeof item.startedAt !== "string" || typeof item.completedAt !== "string") {
      acks.push({ id, status: "rejected", reason: "malformed" });
      continue;
    }
    const checksum = submissionChecksum({ id, surveyId, version: item.version, answers, startedAt: item.startedAt, completedAt: item.completedAt });
    if (checksum !== item.checksum) {
      // Fiche modifiée ou abîmée en route : refusée, elle reste sur le téléphone.
      acks.push({ id, status: "rejected", reason: "checksum" });
      continue;
    }
    const version = survey.versions.find((entry) => entry.version === item.version);
    const issues: Array<{ question: string; issue: string }> = version
      ? checkSubmission(version.form, answers)
      : [{ question: "_form_version", issue: "unknown_version" }];
    if (survey.status === "closed") issues.push({ question: "_survey", issue: "survey_closed" });
    const submission: Submission = {
      id,
      surveyId,
      version: item.version,
      enumeratorId: enumerator.id,
      answers,
      startedAt: item.startedAt.slice(0, 40),
      completedAt: item.completedAt.slice(0, 40),
      receivedAt: now(),
      checksum,
      status: issues.length ? "review" : "ok",
      ...(issues.length ? { issues } : {}),
    };
    const ack: SubmissionAck = { id, status: issues.length ? "review" : "stored" };
    const list = bySurvey.get(surveyId) ?? [];
    list.push({ submission, ack });
    bySurvey.set(surveyId, list);
    acks.push(ack);
  }

  for (const [surveyId, entries] of bySurvey) {
    const stored = await store.appendSubmissions(
      surveyId,
      entries.map((entry) => entry.submission),
    );
    for (const [index, { ack }] of entries.entries()) {
      const result = stored[index];
      // Déjà reçue : même contenu → simple confirmation ; correction de son auteur →
      // révision de la même fiche, à vérifier ; autre auteur → conflit (ADR 0030).
      if (result?.outcome === "duplicate") {
        ack.status = "duplicate";
      } else if (result?.outcome === "revised") {
        ack.status = "review";
        ack.revision = result.revision;
      } else if (result && result.outcome !== "stored") {
        ack.status = "rejected";
        ack.reason = result.outcome;
      }
    }
  }
  await touchEnumerator(enumerator.id);
  return acks;
}

export interface BackupImportResult {
  enumerator: string;
  stored: number;
  duplicate: number;
  review: number;
  rejected: Array<{ id: string; reason: string }>;
  /** Fiches non terminées sur le téléphone : sans empreinte, elles ne peuvent pas être importées. */
  drafts: number;
}

/**
 * Import, par le superviseur, de la sauvegarde d'un téléphone (fichier exporté par
 * l'application enquêteur) : le dernier recours quand l'envoi est impossible.
 * Mêmes contrôles qu'un envoi normal (empreinte, doublons, conflits). Le superviseur
 * peut importer même si l'enquête n'est plus attribuée à cet enquêteur.
 */
export async function importBackup(backup: unknown): Promise<BackupImportResult> {
  const data = backup as { kind?: unknown; enumerator?: { id?: unknown } | null; records?: unknown };
  if (!data || data.kind !== "dataclira-collect-backup" || !Array.isArray(data.records)) throw new CollectError("bad_backup");
  const enumeratorId = typeof data.enumerator?.id === "string" ? data.enumerator.id : "";
  const store = getCollectStore();
  const enumerator = (await store.listEnumerators()).find((entry) => entry.id === enumeratorId);
  if (!enumerator) throw new CollectError("unknown_enumerator", 404);
  const surveys = await store.listSurveys();
  const trusted: EnumeratorRecord = { ...enumerator, surveyIds: surveys.map((survey) => survey.id) };

  type BackupRecord = OutgoingSubmission & { status?: string; enumeratorId?: string };
  const records = (data.records as BackupRecord[]).filter((record) => record && typeof record === "object");
  // Fiches d'un autre enquêteur du même téléphone : importées seulement depuis leur propre sauvegarde.
  const own = records.filter((record) => !record.enumeratorId || record.enumeratorId === enumerator.id);
  const finished = own.filter((record) => record.status !== "draft" && typeof record.checksum === "string");
  const result: BackupImportResult = { enumerator: enumerator.name, stored: 0, duplicate: 0, review: 0, rejected: [], drafts: own.length - finished.length };
  for (let start = 0; start < finished.length; start += MAX_BATCH) {
    const batch = finished.slice(start, start + MAX_BATCH).map((record) => ({
      id: record.id,
      surveyId: record.surveyId,
      version: record.version,
      answers: record.answers,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
      checksum: record.checksum,
    }));
    for (const ack of await receiveSubmissions(trusted, batch)) {
      if (ack.status === "rejected") result.rejected.push({ id: ack.id, reason: ack.reason ?? "rejected" });
      else result[ack.status] += 1;
    }
  }
  return result;
}
