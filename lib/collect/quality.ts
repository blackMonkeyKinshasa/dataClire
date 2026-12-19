/**
 * Contrôle qualité automatique d'une enquête, sur TOUTES les fiches reçues
 * (pensé pour 100 000 fiches et plus : une passe par fiche, un tri par
 * question numérique). Personne ne relit les fiches une par une : le tableau
 * montre où regarder.
 *
 * - Cases vides : une question ne compte que là où elle était posée (présente dans
 *   la version de la fiche, et affichée d'après ses conditions). Une question
 *   cachée par une condition n'est pas « vide ».
 * - Valeurs hors bornes : en dehors du minimum / maximum du questionnaire.
 * - Valeurs aberrantes : au-delà de Q1 − 3 × EI ou Q3 + 3 × EI (écart interquartile,
 *   « valeurs extrêmes » de Tukey), à partir de 20 valeurs.
 * - Fiches trop rapides : durée de saisie inférieure au tiers de la médiane.
 * - Par enquêteur : mêmes indicateurs, pour repérer qui a besoin d'un rappel.
 */
import { answerText, isEmpty, isRelevant, type Answer, type Question, type SurveyForm } from "@/lib/collect/form";
import type { Submission, SurveyVersion } from "@/lib/collect/types";

export type QualityIssueKind = "range" | "outlier";

export interface QuestionQuality {
  name: string;
  label: string;
  required: boolean;
  /** Fiches où la question était posée. */
  asked: number;
  empty: number;
  /** Part de cases vides (0–1) parmi les fiches où la question était posée. */
  emptyRate: number;
  outOfRange: number;
  outliers: number;
  /** Bornes de Tukey (valeurs extrêmes), quand elles ont pu être calculées. */
  fences?: { low: number; high: number; median: number };
}

export interface QualityIssue {
  submissionId: string;
  enumeratorId: string;
  question: string;
  value: string;
  kind: QualityIssueKind;
  /** Bornes dépassées, pour l'explication. */
  limit: string;
}

export interface EnumeratorQuality {
  id: string;
  submissions: number;
  emptyRate: number;
  issues: number;
  fast: number;
}

export interface QualityReport {
  total: number;
  /** Fiches sans aucune case vide parmi les questions posées. */
  complete: number;
  questions: QuestionQuality[];
  issues: QualityIssue[];
  /** Nombre total d'anomalies (la liste `issues` est plafonnée). */
  issueCount: number;
  enumerators: EnumeratorQuality[];
  medianSeconds: number | null;
  fastThresholdSeconds: number | null;
  fastSubmissions: string[];
}

export const MAX_LISTED_ISSUES = 2000;
const MIN_VALUES_FOR_OUTLIERS = 20;
const MIN_SUBMISSIONS_FOR_SPEED = 10;

function quantile(sorted: number[], q: number) {
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const rest = position - base;
  return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
}

function asNumber(value: Answer | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function bound(value: Question["min"]): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round(value: number) {
  return Number.isInteger(value) ? String(value) : value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
}

/**
 * @param questions questions de toutes les versions (`mergedQuestions`), sans les notes
 * @param submissions fiches, corrections validées déjà appliquées
 */
export function qualityReport(versions: SurveyVersion[], questions: Question[], submissions: Submission[]): QualityReport {
  const forms = new Map<number, SurveyForm>(versions.map((version) => [version.version, version.form]));
  const latest = versions[versions.length - 1]?.form;
  // Questions par nom, une fois par version (pas de recherche linéaire par fiche).
  const byVersion = new Map<SurveyForm, Map<string, Question>>();
  const indexOf = (form: SurveyForm) => {
    let index = byVersion.get(form);
    if (!index) {
      index = new Map(form.questions.map((question) => [question.name, question]));
      byVersion.set(form, index);
    }
    return index;
  };
  const stats = new Map<string, { asked: number; empty: number; outOfRange: number; outliers: number }>();
  for (const question of questions) stats.set(question.name, { asked: 0, empty: 0, outOfRange: 0, outliers: 0 });
  const numeric = questions.filter((question) => question.type === "integer" || question.type === "decimal");
  const values = new Map<string, number[]>(numeric.map((question) => [question.name, []]));
  const byEnumerator = new Map<string, { submissions: number; asked: number; empty: number; issues: number; fast: number }>();
  const issues: QualityIssue[] = [];
  let issueCount = 0;
  let complete = 0;

  const enumeratorOf = (id: string) => {
    let entry = byEnumerator.get(id);
    if (!entry) {
      entry = { submissions: 0, asked: 0, empty: 0, issues: 0, fast: 0 };
      byEnumerator.set(id, entry);
    }
    return entry;
  };
  const addIssue = (issue: QualityIssue) => {
    issueCount += 1;
    enumeratorOf(issue.enumeratorId).issues += 1;
    if (issues.length < MAX_LISTED_ISSUES) issues.push(issue);
  };

  // 1re passe : cases vides, hors bornes, valeurs numériques.
  for (const submission of submissions) {
    const form = forms.get(submission.version) ?? latest;
    const enumerator = enumeratorOf(submission.enumeratorId);
    enumerator.submissions += 1;
    if (!form) continue;
    const present = indexOf(form);
    let gaps = 0;
    for (const question of questions) {
      const own = present.get(question.name);
      if (!own) continue;
      if (!isRelevant(form, own, submission.answers)) continue;
      const entry = stats.get(question.name)!;
      entry.asked += 1;
      enumerator.asked += 1;
      const value = submission.answers[question.name];
      if (isEmpty(value as Answer)) {
        entry.empty += 1;
        enumerator.empty += 1;
        gaps += 1;
        continue;
      }
      if (own.type !== "integer" && own.type !== "decimal") continue;
      const number = asNumber(value);
      if (number === null) continue;
      values.get(question.name)?.push(number);
      const min = bound(own.min);
      const max = bound(own.max);
      if ((min !== null && number < min) || (max !== null && number > max)) {
        entry.outOfRange += 1;
        addIssue({
          submissionId: submission.id,
          enumeratorId: submission.enumeratorId,
          question: question.name,
          value: answerText(value as Answer),
          kind: "range",
          limit: `${min ?? "−∞"} – ${max ?? "+∞"}`,
        });
      }
    }
    if (gaps === 0) complete += 1;
  }

  // 2e passe : valeurs extrêmes de Tukey, question par question.
  const fences = new Map<string, { low: number; high: number; median: number }>();
  for (const question of numeric) {
    const list = values.get(question.name)!;
    if (list.length < MIN_VALUES_FOR_OUTLIERS) continue;
    const sortedArray = Array.from(Float64Array.from(list).sort());
    const q1 = quantile(sortedArray, 0.25);
    const q3 = quantile(sortedArray, 0.75);
    const iqr = q3 - q1;
    if (iqr <= 0) continue;
    fences.set(question.name, { low: q1 - 3 * iqr, high: q3 + 3 * iqr, median: quantile(sortedArray, 0.5) });
  }
  if (fences.size) {
    for (const submission of submissions) {
      for (const [name, fence] of fences) {
        const number = asNumber(submission.answers[name]);
        if (number === null || (number >= fence.low && number <= fence.high)) continue;
        stats.get(name)!.outliers += 1;
        addIssue({
          submissionId: submission.id,
          enumeratorId: submission.enumeratorId,
          question: name,
          value: answerText(submission.answers[name] as Answer),
          kind: "outlier",
          limit: `${round(fence.low)} – ${round(fence.high)}`,
        });
      }
    }
  }

  // Durée de saisie.
  const durations = submissions
    .map((submission) => ({ id: submission.id, enumerator: submission.enumeratorId, seconds: (Date.parse(submission.completedAt) - Date.parse(submission.startedAt)) / 1000 }))
    .filter((item) => Number.isFinite(item.seconds) && item.seconds >= 0);
  let medianSeconds: number | null = null;
  let fastThresholdSeconds: number | null = null;
  const fastSubmissions: string[] = [];
  if (durations.length >= MIN_SUBMISSIONS_FOR_SPEED) {
    const sorted = durations.map((item) => item.seconds).sort((a, b) => a - b);
    medianSeconds = quantile(sorted, 0.5);
    fastThresholdSeconds = medianSeconds / 3;
    for (const item of durations) {
      if (item.seconds < fastThresholdSeconds) {
        fastSubmissions.push(item.id);
        enumeratorOf(item.enumerator).fast += 1;
      }
    }
  }

  return {
    total: submissions.length,
    complete,
    questions: questions.map((question) => {
      const entry = stats.get(question.name)!;
      return {
        name: question.name,
        label: question.label,
        required: question.required,
        asked: entry.asked,
        empty: entry.empty,
        emptyRate: entry.asked ? entry.empty / entry.asked : 0,
        outOfRange: entry.outOfRange,
        outliers: entry.outliers,
        fences: fences.get(question.name),
      };
    }),
    issues,
    issueCount,
    enumerators: Array.from(byEnumerator, ([id, entry]) => ({
      id,
      submissions: entry.submissions,
      emptyRate: entry.asked ? entry.empty / entry.asked : 0,
      issues: entry.issues,
      fast: entry.fast,
    })).sort((a, b) => b.issues + b.fast - (a.issues + a.fast) || b.emptyRate - a.emptyRate),
    medianSeconds,
    fastThresholdSeconds,
    fastSubmissions,
  };
}

/** Liste des anomalies en CSV (ouvrable dans Excel), pour la répartir entre superviseurs. */
export function issuesCsv(report: QualityReport, names: Record<string, string>): string {
  const escape = (value: string) => (/[",;\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const lines = [["fiche", "enqueteur", "question", "valeur", "probleme", "attendu"].join(",")];
  for (const issue of report.issues) {
    lines.push(
      [issue.submissionId, names[issue.enumeratorId] ?? issue.enumeratorId, issue.question, issue.value, issue.kind === "range" ? "hors bornes" : "valeur aberrante", issue.limit]
        .map(escape)
        .join(","),
    );
  }
  return lines.join("\n");
}
