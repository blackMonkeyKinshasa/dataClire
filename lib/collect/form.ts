/**
 * Questionnaire de collecte : c'est aussi le dictionnaire des variables de l'enquête.
 * Chaque question = une variable (nom, libellé, type, unité, bornes, modalités).
 *
 * Ce module ne dépend ni du navigateur ni du serveur : le même code valide une fiche
 * sur le téléphone de l'enquêteur (hors ligne) et à la réception sur le serveur.
 */
import { sha256Hex } from "@/lib/collect/sha256";

export type QuestionType =
  | "text"
  | "integer"
  | "decimal"
  | "select_one"
  | "select_multiple"
  | "date"
  | "geopoint"
  | "note";

export interface Choice {
  value: string;
  label: string;
}

export type ConditionOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "selected" | "answered";

/** « Afficher cette question si … » (toutes les conditions doivent être vraies). */
export interface Condition {
  question: string;
  op: ConditionOp;
  value?: string;
}

export type VariableRoleHint =
  | "ID"
  | "Demographic"
  | "Anthropometry"
  | "Economic"
  | "Socioeconomic"
  | "Outcome"
  | "Experimental"
  | "Ethics"
  | "Other";

export interface Question {
  id: string;
  /** Nom de variable (colonne) : lettres, chiffres, _ ; commence par une lettre. */
  name: string;
  label: string;
  hint?: string;
  type: QuestionType;
  required: boolean;
  /** Bornes pour integer / decimal (valeur) et date (AAAA-MM-JJ). */
  min?: number | string | null;
  max?: number | string | null;
  unit?: string;
  choices?: Choice[];
  relevant?: Condition[];
  role?: VariableRoleHint;
}

export interface SurveyForm {
  questions: Question[];
}

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracy?: number;
}

export type Answer = string | number | string[] | GeoPoint | null;
export type Answers = Record<string, Answer>;

export const QUESTION_TYPES: QuestionType[] = [
  "text",
  "integer",
  "decimal",
  "select_one",
  "select_multiple",
  "date",
  "geopoint",
  "note",
];

const NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** Colonnes ajoutées à chaque fiche (jamais un nom de question). */
export const META_COLUMNS = ["_submission_id", "_enumerator", "_submitted_at", "_form_version"] as const;

export function isEmpty(value: Answer | undefined): boolean {
  return value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
}

function asNumber(value: Answer | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function compare(left: Answer | undefined, right: string | undefined): number | null {
  const a = asNumber(left ?? null);
  const b = asNumber(right ?? null);
  if (a !== null && b !== null) return a - b;
  if (typeof left === "string" && typeof right === "string") return left < right ? -1 : left > right ? 1 : 0;
  return null;
}

export function conditionHolds(condition: Condition, answers: Answers): boolean {
  const value = answers[condition.question];
  switch (condition.op) {
    case "answered":
      return !isEmpty(value);
    case "selected":
      return Array.isArray(value) ? value.includes(condition.value ?? "") : value === condition.value;
    case "eq":
      return !isEmpty(value) && compare(value, condition.value) === 0;
    case "neq":
      return isEmpty(value) || compare(value, condition.value) !== 0;
    default: {
      if (isEmpty(value)) return false;
      const diff = compare(value, condition.value);
      if (diff === null) return false;
      if (condition.op === "gt") return diff > 0;
      if (condition.op === "gte") return diff >= 0;
      if (condition.op === "lt") return diff < 0;
      return diff <= 0;
    }
  }
}

/** La question s'affiche-t-elle avec les réponses données ? (une question cachée cache aussi celles qui en dépendent) */
export function isRelevant(form: SurveyForm, question: Question, answers: Answers, seen = new Set<string>()): boolean {
  if (!question.relevant?.length) return true;
  if (seen.has(question.name)) return false;
  seen.add(question.name);
  return question.relevant.every((condition) => {
    const source = form.questions.find((item) => item.name === condition.question);
    if (source && !isRelevant(form, source, answers, seen)) return false;
    return conditionHolds(condition, answers);
  });
}

export function visibleQuestions(form: SurveyForm, answers: Answers): Question[] {
  return form.questions.filter((question) => isRelevant(form, question, answers));
}

export type AnswerIssue =
  | "required"
  | "not_integer"
  | "not_number"
  | "below_min"
  | "above_max"
  | "bad_choice"
  | "bad_date"
  | "bad_geopoint"
  | "too_long";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Contrôle une réponse ; `null` = valide. */
export function checkAnswer(question: Question, value: Answer | undefined): AnswerIssue | null {
  if (question.type === "note") return null;
  if (isEmpty(value)) return question.required ? "required" : null;
  switch (question.type) {
    case "text":
      return typeof value === "string" && value.length <= 5000 ? null : "too_long";
    case "integer":
    case "decimal": {
      const number = asNumber(value ?? null);
      if (number === null) return "not_number";
      if (question.type === "integer" && !Number.isInteger(number)) return "not_integer";
      const min = asNumber((question.min ?? null) as Answer);
      const max = asNumber((question.max ?? null) as Answer);
      if (min !== null && number < min) return "below_min";
      if (max !== null && number > max) return "above_max";
      return null;
    }
    case "select_one": {
      const allowed = new Set((question.choices ?? []).map((choice) => choice.value));
      return typeof value === "string" && allowed.has(value) ? null : "bad_choice";
    }
    case "select_multiple": {
      const allowed = new Set((question.choices ?? []).map((choice) => choice.value));
      return Array.isArray(value) && value.every((item) => allowed.has(item)) ? null : "bad_choice";
    }
    case "date": {
      // Aller-retour : « 2026-02-30 » n'existe pas (Date.parse l'accepterait en le décalant).
      if (typeof value !== "string" || !DATE_RE.test(value)) return "bad_date";
      const parsed = new Date(`${value}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return "bad_date";
      if (typeof question.min === "string" && question.min && value < question.min) return "below_min";
      if (typeof question.max === "string" && question.max && value > question.max) return "above_max";
      return null;
    }
    case "geopoint": {
      const point = value as GeoPoint;
      const ok =
        typeof point === "object" &&
        point !== null &&
        !Array.isArray(point) &&
        Math.abs(point.lat) <= 90 &&
        Math.abs(point.lng) <= 180;
      return ok ? null : "bad_geopoint";
    }
  }
}

export function issueMessage(issue: AnswerIssue, question: Question, locale: "fr" | "en" = "fr"): string {
  const fr = locale === "fr";
  const bound = (value: unknown) => `${value}${question.unit ? ` ${question.unit}` : ""}`;
  switch (issue) {
    case "required":
      return fr ? "Réponse obligatoire." : "An answer is required.";
    case "not_integer":
      return fr ? "Entrez un nombre entier." : "Enter a whole number.";
    case "not_number":
      return fr ? "Entrez un nombre." : "Enter a number.";
    case "below_min":
      return fr ? `Valeur trop petite (minimum ${bound(question.min)}).` : `Value too small (minimum ${bound(question.min)}).`;
    case "above_max":
      return fr ? `Valeur trop grande (maximum ${bound(question.max)}).` : `Value too large (maximum ${bound(question.max)}).`;
    case "bad_choice":
      return fr ? "Choisissez parmi les réponses proposées." : "Pick one of the listed answers.";
    case "bad_date":
      return fr ? "Date invalide." : "Invalid date.";
    case "bad_geopoint":
      return fr ? "Position GPS invalide." : "Invalid GPS position.";
    case "too_long":
      return fr ? "Texte trop long." : "Text too long.";
  }
}

export interface SubmissionIssue {
  question: string;
  issue: AnswerIssue | "unknown_question";
}

/**
 * Contrôle une fiche complète : réponses des questions affichées, et aucune réponse
 * à une question inconnue. Les réponses des questions cachées sont ignorées.
 */
export function checkSubmission(form: SurveyForm, answers: Answers): SubmissionIssue[] {
  const issues: SubmissionIssue[] = [];
  const known = new Set(form.questions.map((question) => question.name));
  for (const name of Object.keys(answers)) {
    if (!known.has(name) && name !== ZONE_KEY) issues.push({ question: name, issue: "unknown_question" });
  }
  for (const question of form.questions) {
    if (!isRelevant(form, question, answers)) continue;
    const issue = checkAnswer(question, answers[question.name]);
    if (issue) issues.push({ question: question.name, issue });
  }
  return issues;
}

/**
 * Zone de la fiche (recensement, ADR 0032) : rangée dans les réponses sous cette clé
 * réservée (un nom de question commence toujours par une lettre), donc protégée par
 * l'empreinte. La base la vérifie à la réception.
 */
export const ZONE_KEY = "_zone";

/** Ne garde que les réponses des questions affichées (une réponse devenue cachée est effacée). */
export function cleanAnswers(form: SurveyForm, answers: Answers): Answers {
  const out: Answers = {};
  if (typeof answers[ZONE_KEY] === "string" && answers[ZONE_KEY]) out[ZONE_KEY] = answers[ZONE_KEY];
  for (const question of visibleQuestions(form, answers)) {
    if (question.type === "note") continue;
    const value = answers[question.name];
    if (!isEmpty(value)) out[question.name] = value ?? null;
  }
  return out;
}

export type FormProblem =
  | { code: "empty" }
  | { code: "bad_name" | "duplicate_name" | "reserved_name" | "no_label" | "no_choices" | "duplicate_choice"; question: string }
  | { code: "bad_condition"; question: string; target: string }
  | { code: "bad_bounds"; question: string };

/** Contrôle le questionnaire avant publication. */
export function checkForm(form: SurveyForm): FormProblem[] {
  const problems: FormProblem[] = [];
  if (!form.questions.some((question) => question.type !== "note")) problems.push({ code: "empty" });
  const seen = new Set<string>();
  const reserved = new Set<string>(META_COLUMNS);
  form.questions.forEach((question, index) => {
    const name = question.name || `#${index + 1}`;
    if (!NAME_RE.test(question.name)) problems.push({ code: "bad_name", question: name });
    else if (reserved.has(question.name.toLowerCase())) problems.push({ code: "reserved_name", question: name });
    else if (seen.has(question.name.toLowerCase())) problems.push({ code: "duplicate_name", question: name });
    seen.add(question.name.toLowerCase());
    if (!question.label.trim()) problems.push({ code: "no_label", question: name });
    if (question.type === "select_one" || question.type === "select_multiple") {
      const choices = question.choices ?? [];
      if (!choices.length || choices.some((choice) => !choice.value.trim() || !choice.label.trim()))
        problems.push({ code: "no_choices", question: name });
      if (new Set(choices.map((choice) => choice.value)).size !== choices.length)
        problems.push({ code: "duplicate_choice", question: name });
    }
    if (question.type === "integer" || question.type === "decimal") {
      const min = asNumber((question.min ?? null) as Answer);
      const max = asNumber((question.max ?? null) as Answer);
      if (min !== null && max !== null && min > max) problems.push({ code: "bad_bounds", question: name });
    }
    // Une condition ne peut viser qu'une question placée AVANT (sinon la saisie tourne en rond).
    const earlier = new Set(form.questions.slice(0, index).map((item) => item.name));
    for (const condition of question.relevant ?? []) {
      if (!earlier.has(condition.question)) problems.push({ code: "bad_condition", question: name, target: condition.question });
    }
  });
  return problems;
}

/** Transforme un libellé en nom de variable valide (« Poids de l'enfant » → poids_de_l_enfant). */
export function suggestName(label: string, taken: Iterable<string> = []): string {
  const base =
    label
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "question";
  const start = /^[a-z]/.test(base) ? base : `q_${base}`;
  const used = new Set(Array.from(taken, (name) => name.toLowerCase()));
  let name = start;
  let suffix = 2;
  while (used.has(name) || (META_COLUMNS as readonly string[]).includes(name)) name = `${start}_${suffix++}`;
  return name;
}

/** JSON à clés triées : même texte, donc même empreinte, sur le téléphone et le serveur. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

/**
 * Signature d'un questionnaire, indépendante de la forme d'écriture (ordre des clés,
 * champ absent / vide / null) : sert à savoir si le brouillon diffère de la version publiée.
 */
export function formSignature(form: SurveyForm): string {
  return canonicalJson(
    form.questions.map((q) => ({
      id: q.id,
      name: q.name,
      label: q.label,
      hint: q.hint || "",
      type: q.type,
      required: q.required === true,
      min: q.min ?? null,
      max: q.max ?? null,
      unit: q.unit || "",
      choices: (q.choices ?? []).map((choice) => ({ value: choice.value, label: choice.label })),
      relevant: (q.relevant ?? []).map((c) => ({ question: c.question, op: c.op, value: c.value ?? null })),
      role: q.role || "",
    })),
  );
}

/** Ce qui est protégé par l'empreinte d'une fiche. */
export interface SubmissionPayload {
  id: string;
  surveyId: string;
  version: number;
  answers: Answers;
  startedAt: string;
  completedAt: string;
}

/** Empreinte SHA-256 d'une fiche : le serveur refuse une fiche altérée en route. */
export function submissionChecksum(payload: SubmissionPayload): string {
  return sha256Hex(
    canonicalJson({
      id: payload.id,
      surveyId: payload.surveyId,
      version: payload.version,
      answers: payload.answers,
      startedAt: payload.startedAt,
      completedAt: payload.completedAt,
    }),
  );
}

/** Identifiant unique de fiche, créé sur le téléphone (renvoyer deux fois = même fiche). */
export function newSubmissionId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Réponse en texte court, pour l'affichage (listes, aperçus, demandes de correction). */
export function answerText(value: Answer | undefined, question?: Question): string {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value)) {
    return value.map((item) => question?.choices?.find((choice) => choice.value === item)?.label ?? item).join(", ");
  }
  if (typeof value === "object") return `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}`;
  const text = String(value);
  if (question?.type === "select_one") return question.choices?.find((choice) => choice.value === text)?.label ?? text;
  return question?.unit && (question.type === "integer" || question.type === "decimal") ? `${text} ${question.unit}` : text;
}

/** Même réponse (comparaison des corrections avec la valeur enregistrée ; 25 et "25" sont égaux). */
export function sameAnswer(a: Answer | undefined, b: Answer | undefined): boolean {
  const norm = (value: Answer | undefined) => (value === undefined || value === "" ? null : typeof value === "number" ? String(value) : value);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}
