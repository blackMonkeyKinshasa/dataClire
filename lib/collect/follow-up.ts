/**
 * Suivi de patients (ADR 0035) : lecture du fichier importé, échéances des visites,
 * évolution d'une variable dans la cohorte. Fonctions pures, testées dans
 * `follow-up.test.ts`.
 */

/** Lignes envoyées par appel à `import_follow_up_cases` / `import_case_visits`. */
export const FOLLOW_UP_BATCH = 5_000;
/** Lignes lues au plus dans un fichier. */
export const FOLLOW_UP_MAX_ROWS = 100_000;
/** Variables suivies au plus (courbes, téléphone). */
export const FOLLOW_UP_MAX_KEYS = 6;
/** Clé réservée du dossier dans les réponses (comme `_zone`, ADR 0032). */
export const CASE_KEY = "_case";
/** Nouveau patient inscrit sur le téléphone : code et nom. */
export const CASE_CODE_KEY = "_case_code";
export const CASE_LABEL_KEY = "_case_label";

export type Value = string | number;

export interface CaseRow {
  code: string;
  label?: string;
  attributes?: Record<string, string>;
  agentId?: string;
  enrolledOn?: string;
}

export interface VisitRow {
  code: string;
  date: string;
  values: Record<string, Value>;
}

export type ColumnRole = "code" | "label" | "agent" | "enrolled" | "date" | "question" | "attribute" | "ignored";

export interface ParsedFollowUp {
  columns: Array<{ header: string; role: ColumnRole; question?: string }>;
  cases: CaseRow[];
  visits: VisitRow[];
  /** Erreurs, avec le numéro de ligne du fichier (1 = en-tête). */
  errors: string[];
  /** Noms d'infirmières (ou d'enquêteurs) du fichier introuvables dans l'enquête. */
  unknownAgents: string[];
}

export const normalizeHeader = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

const CODE = new Set([
  "code",
  "id",
  "identifiant",
  "patient",
  "code_patient",
  "id_patient",
  "numero",
  "numero_patient",
  "dossier",
  "participant",
  "participant_id",
  "case_id",
]);
const LABEL = new Set(["nom", "name", "label", "nom_patient", "nom_complet", "patient_nom", "full_name"]);
const AGENT = new Set(["infirmiere", "infirmier", "enqueteur", "enqueteuse", "agent", "responsable", "nurse", "enumerator"]);
const ENROLLED = new Set(["date_entree", "date_inclusion", "inclusion", "entree", "date_enrolement", "enrolled", "enrolment_date", "enrollment_date"]);
const DATE = new Set(["date", "date_visite", "visite", "date_de_visite", "visit_date", "date_consultation", "consultation"]);

/** Date du fichier → « AAAA-MM-JJ » (formats : ISO, JJ/MM/AAAA, JJ-MM-AAAA, JJ.MM.AAAA, date Excel). */
export function toIsoDate(value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined;
    // Excel lu avec cellDates : minuit local ; on garde le jour affiché.
    const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  }
  if (typeof value === "number" && value > 20_000 && value < 80_000) {
    // Numéro de série Excel (jours depuis le 30/12/1899).
    return new Date(Math.round((value - 25_569) * 86_400_000)).toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text);
  let [year, month, day] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
  if (!match) {
    match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
    if (!match) return undefined;
    [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date.toISOString().slice(0, 10);
}

/** Valeur d'une cellule : nombre si elle en a l'air (virgule décimale acceptée), sinon texte. */
export function toValue(value: unknown): Value | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (value instanceof Date) return toIsoDate(value);
  const text = String(value).trim();
  if (!text) return undefined;
  if (/^-?\d+([.,]\d+)?$/.test(text)) return Number(text.replace(",", "."));
  return text.slice(0, 2000);
}

const cellText = (value: unknown) => (value === null || value === undefined ? "" : value instanceof Date ? (toIsoDate(value) ?? "") : String(value).trim());

/**
 * Lit le tableau importé (CSV ou feuille Excel, en-tête en première ligne). Une ligne
 * par patient, ou une ligne par visite (plusieurs lignes par code, avec une colonne de
 * date). Colonnes reconnues : code du patient (obligatoire), nom, infirmière (nom d'une
 * personne de terrain de l'enquête), date d'entrée, date de visite ; une colonne qui porte
 * le nom d'une question du questionnaire devient une valeur de visite ; les autres sont
 * les données de départ du patient (sexe, âge, type de diabète…).
 */
export function parseFollowUpRows(rows: unknown[][], questionNames: string[], agents: Array<{ id: string; name: string }>): ParsedFollowUp {
  const errors: string[] = [];
  const header = (rows[0] ?? []).map(cellText);
  const questions = new Map(questionNames.map((name) => [normalizeHeader(name), name]));
  const agentByName = new Map(agents.map((agent) => [normalizeHeader(agent.name), agent.id]));
  const taken = new Set<ColumnRole>();
  const columns = header.map((raw): ParsedFollowUp["columns"][number] => {
    const key = normalizeHeader(raw);
    if (!key) return { header: raw, role: "ignored" };
    const single = (role: ColumnRole, set: Set<string>) => set.has(key) && !taken.has(role) && (taken.add(role), true);
    if (questions.has(key)) return { header: raw, role: "question", question: questions.get(key) };
    if (single("code", CODE)) return { header: raw, role: "code" };
    if (single("label", LABEL)) return { header: raw, role: "label" };
    if (single("agent", AGENT)) return { header: raw, role: "agent" };
    if (single("enrolled", ENROLLED)) return { header: raw, role: "enrolled" };
    if (single("date", DATE)) return { header: raw, role: "date" };
    return { header: raw, role: "attribute" };
  });
  const at = (role: ColumnRole) => columns.findIndex((column) => column.role === role);
  const codeAt = at("code");
  if (codeAt < 0) {
    return {
      columns,
      cases: [],
      visits: [],
      unknownAgents: [],
      errors: ["Colonne du code patient introuvable (« code », « id », « patient » ou « identifiant »)."],
    };
  }
  const [labelAt, agentAt, enrolledAt, dateAt] = [at("label"), at("agent"), at("enrolled"), at("date")];
  const cases = new Map<string, CaseRow>();
  const visits: VisitRow[] = [];
  const unknownAgents = new Set<string>();
  const body = rows.slice(1, FOLLOW_UP_MAX_ROWS + 1);
  if (rows.length - 1 > FOLLOW_UP_MAX_ROWS) errors.push(`Fichier tronqué : ${FOLLOW_UP_MAX_ROWS} lignes lues au plus.`);
  body.forEach((row, index) => {
    const line = index + 2;
    if (!row || row.every((cell) => cellText(cell) === "")) return;
    const code = cellText(row[codeAt])
      .replace(/[\p{Cc}]/gu, "")
      .slice(0, 64);
    if (!code) {
      if (errors.length < 50) errors.push(`Ligne ${line} : code patient vide, ligne ignorée.`);
      return;
    }
    const item = cases.get(code) ?? { code };
    const label =
      labelAt >= 0
        ? cellText(row[labelAt])
            .replace(/[\p{Cc}]/gu, "")
            .slice(0, 200)
        : "";
    if (label && !item.label) item.label = label;
    if (agentAt >= 0) {
      const name = cellText(row[agentAt]);
      if (name) {
        const id = agentByName.get(normalizeHeader(name));
        if (id) item.agentId = id;
        else unknownAgents.add(name);
      }
    }
    if (enrolledAt >= 0 && !item.enrolledOn) {
      const date = toIsoDate(row[enrolledAt]);
      if (date) item.enrolledOn = date;
      else if (cellText(row[enrolledAt]) && errors.length < 50) errors.push(`Ligne ${line} : date d'entrée illisible (« ${cellText(row[enrolledAt])} »).`);
    }
    columns.forEach((column, at) => {
      if (column.role !== "attribute") return;
      const text = cellText(row[at]).slice(0, 500);
      if (text && !(item.attributes && column.header in item.attributes)) item.attributes = { ...item.attributes, [column.header]: text };
    });
    cases.set(code, item);
    const values: Record<string, Value> = {};
    columns.forEach((column, at) => {
      if (column.role !== "question" || !column.question) return;
      const value = toValue(row[at]);
      if (value !== undefined) values[column.question] = value;
    });
    if (Object.keys(values).length === 0) return;
    const date = dateAt >= 0 ? toIsoDate(row[dateAt]) : (item.enrolledOn ?? undefined);
    if (!date) {
      if (errors.length < 50) errors.push(`Ligne ${line} : valeurs sans date de visite lisible, visite ignorée.`);
      return;
    }
    visits.push({ code, date, values });
  });
  return { columns, cases: [...cases.values()], visits, errors, unknownAgents: [...unknownAgents] };
}

// ------------------------------------------------------------------ échéances

export type DueTone = "late" | "soon" | "ok" | "none" | "closed";

export interface DueInfo {
  tone: DueTone;
  /** Date de la prochaine visite attendue (AAAA-MM-JJ). */
  due?: string;
  /** Jours de retard (positif) ou restants (négatif). */
  days?: number;
}

const DAY = 86_400_000;
const toDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const todayIso = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/**
 * Prochaine visite : dernière visite (ou date d'entrée, ou création du dossier) + rythme.
 * En retard au-delà de l'échéance, « bientôt » dans les 7 jours qui la précèdent.
 */
export function dueOf(
  item: { status: string; lastVisit?: string | null; enrolledOn?: string | null; createdAt?: string | null },
  days: number | null | undefined,
  today = todayIso(),
): DueInfo {
  if (item.status === "closed") return { tone: "closed" };
  if (!days) return { tone: "none" };
  const from = item.lastVisit ?? item.enrolledOn ?? item.createdAt?.slice(0, 10);
  if (!from) return { tone: "none" };
  const due = toDay(from) + days * DAY;
  const late = Math.round((toDay(today) - due) / DAY);
  const iso = new Date(due).toISOString().slice(0, 10);
  if (late > 0) return { tone: "late", due: iso, days: late };
  if (late >= -7) return { tone: "soon", due: iso, days: late };
  return { tone: "ok", due: iso, days: late };
}

// ------------------------------------------------------------------ évolution

export const numeric = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+([.,]\d+)?$/.test(value.trim())) return Number(value.trim().replace(",", "."));
  return undefined;
};

export interface SeriesPoint {
  caseId: string;
  date: string;
  values: Record<string, unknown>;
}

export interface CohortBucket {
  /** Mois de suivi depuis la première visite du patient (0 = première visite). */
  month: number;
  patients: number;
  mean: number;
  median: number;
}

const median = (sorted: number[]) => {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Évolution d'une variable dans la cohorte, par mois de suivi : chaque patient compte une
 * fois par mois (sa dernière valeur du mois), mois 0 = sa première visite. Les mois suivis
 * par moins de `minPatients` patients sont retirés (moyenne trop fragile).
 */
export function cohortEvolution(points: SeriesPoint[], key: string, minPatients = 3, maxMonths = 60): CohortBucket[] {
  const byCase = new Map<string, Array<{ date: string; value: number }>>();
  for (const point of points) {
    const value = numeric(point.values[key]);
    if (value === undefined) continue;
    const list = byCase.get(point.caseId) ?? [];
    list.push({ date: point.date, value });
    byCase.set(point.caseId, list);
  }
  const buckets = new Map<number, Map<string, number>>();
  for (const [caseId, list] of byCase) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const start = toDay(list[0].date);
    for (const item of list) {
      const month = Math.floor((toDay(item.date) - start) / (30.4375 * DAY));
      if (month > maxMonths) continue;
      const bucket = buckets.get(month) ?? new Map<string, number>();
      bucket.set(caseId, item.value);
      buckets.set(month, bucket);
    }
  }
  return [...buckets.entries()]
    .filter(([, bucket]) => bucket.size >= minPatients)
    .map(([month, bucket]) => {
      const values = [...bucket.values()].sort((a, b) => a - b);
      return { month, patients: values.length, mean: values.reduce((sum, value) => sum + value, 0) / values.length, median: median(values) };
    })
    .sort((a, b) => a.month - b.month);
}

export interface ChangeSummary {
  /** Patients avec au moins deux valeurs. */
  patients: number;
  down: number;
  stable: number;
  up: number;
  /** Variation moyenne entre première et dernière valeur. */
  meanChange: number;
  firstMean: number;
  lastMean: number;
}

/** Première → dernière valeur de chaque patient : baisse, stable (± `tolerance` relative), hausse. */
export function changeSummary(
  rows: Array<{ visits: number; firstValues: Record<string, unknown>; lastValues: Record<string, unknown> }>,
  key: string,
  tolerance = 0.05,
): ChangeSummary | null {
  let [patients, down, stable, up, change, first, last] = [0, 0, 0, 0, 0, 0, 0];
  for (const row of rows) {
    const a = numeric(row.firstValues[key]);
    const b = numeric(row.lastValues[key]);
    if (a === undefined || b === undefined || row.visits < 2) continue;
    patients += 1;
    change += b - a;
    first += a;
    last += b;
    const relative = a === 0 ? (b === 0 ? 0 : Math.sign(b)) : (b - a) / Math.abs(a);
    if (relative < -tolerance) down += 1;
    else if (relative > tolerance) up += 1;
    else stable += 1;
  }
  if (patients === 0) return null;
  return { patients, down, stable, up, meanChange: change / patients, firstMean: first / patients, lastMean: last / patients };
}

/** Valeurs d'une variable d'un patient, dans l'ordre (pour la courbe de sa fiche). */
export function caseSeries(timeline: Array<{ date: string; values: Record<string, unknown> }>, key: string): Array<{ date: string; value: number }> {
  return timeline
    .map((visit) => ({ date: visit.date, value: numeric(visit.values[key]) }))
    .filter((point): point is { date: string; value: number } => point.value !== undefined);
}

/** Nouveau code patient proposé sur le téléphone : préfixe de l'infirmière + date + suffixe. */
export function newCaseCode(prefix: string, now = new Date(), random = Math.random): string {
  const letters = normalizeHeader(prefix).replace(/_/g, "").toUpperCase().slice(0, 3) || "P";
  const stamp = now.toISOString().slice(2, 10).replace(/-/g, "");
  const suffix = Math.floor(random() * 36 ** 3)
    .toString(36)
    .toUpperCase()
    .padStart(3, "0");
  return `${letters}-${stamp}-${suffix}`;
}
