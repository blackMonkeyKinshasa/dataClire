/**
 * Fiches reçues → tableau Moko, avec le dictionnaire issu du questionnaire
 * (types, libellés, bornes et modalités déjà connus : rien à deviner).
 */
import type { Question, SurveyForm } from "@/lib/collect/form";
import type { Submission, SurveyVersion } from "@/lib/collect/types";
import { tableFromRows, type ColumnarTable } from "@/lib/engine/table";
import type { CodebookVariable, DataRow, VariableType } from "@/types";

function variableType(question: Question): VariableType {
  switch (question.type) {
    case "integer":
    case "decimal":
      return "numeric";
    case "select_one":
      return (question.choices?.length ?? 0) === 2 ? "binary" : "categorical";
    case "date":
      return "date";
    default:
      return question.role === "ID" ? "id" : "text";
  }
}

function numberBound(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** Fusionne les questions de toutes les versions (une variable retirée reste lisible dans les anciennes fiches). */
export function mergedQuestions(versions: SurveyVersion[]): Question[] {
  const byName = new Map<string, Question>();
  for (const version of versions) {
    for (const question of version.form.questions) {
      if (question.type === "note") continue;
      byName.set(question.name, question);
    }
  }
  // Ordre de la version la plus récente, puis les variables retirées depuis.
  const latest = versions[versions.length - 1]?.form.questions.map((question) => question.name) ?? [];
  const ordered = latest.filter((name) => byName.has(name));
  for (const name of byName.keys()) if (!ordered.includes(name)) ordered.push(name);
  return ordered.map((name) => byName.get(name)!);
}

export function formCodebook(questions: Question[], withSupervisor = false, withCase = false): CodebookVariable[] {
  const meta: CodebookVariable[] = [
    { name: "_submission_id", label: "Identifiant de la fiche", type: "id", role: "ID", missingValues: [] },
    // Suivi (ADR 0035) : regroupe les visites d'un même patient (analyse longitudinale).
    ...(withCase ? [{ name: "_patient", label: "Patient suivi (code)", type: "id", role: "ID", missingValues: [] } satisfies CodebookVariable] : []),
    { name: "_enumerator", label: "Enquêteur (pseudonyme)", type: "categorical", role: "Other", missingValues: [] },
    ...(withSupervisor
      ? [{ name: "_supervisor", label: "Équipe : superviseur (pseudonyme)", type: "categorical", role: "Other", missingValues: [] } satisfies CodebookVariable]
      : []),
    { name: "_submitted_at", label: "Fin de saisie", type: "date", role: "Other", missingValues: [] },
    { name: "_form_version", label: "Version du questionnaire", type: "categorical", role: "Other", missingValues: [] },
  ];
  return [
    ...questions.map(
      (question): CodebookVariable => ({
        name: question.name,
        label: question.unit ? `${question.label} (${question.unit})` : question.label,
        type: variableType(question),
        role: question.role ?? "Other",
        min: question.type === "integer" || question.type === "decimal" ? numberBound(question.min) : null,
        max: question.type === "integer" || question.type === "decimal" ? numberBound(question.max) : null,
        missingValues: [],
        ...(question.type === "select_one" || question.type === "select_multiple"
          ? { categories: (question.choices ?? []).map((choice) => choice.value) }
          : {}),
      }),
    ),
    ...meta,
  ];
}

export function submissionsTable(
  form: SurveyForm | Question[],
  submissions: Submission[],
  /** Pseudonymes des enquêteurs (ADR 0017) : jamais leur nom. */
  enumeratorNames: Record<string, string>,
  /**
   * Équipe de chaque enquêteur dans l'enquête (ADR 0019) : pseudonyme de son superviseur.
   * Donnée → colonne `_supervisor` (vide pour un enquêteur sans superviseur).
   */
  supervisorOf?: Record<string, string>,
): ColumnarTable {
  const questions = Array.isArray(form) ? form : form.questions.filter((question) => question.type !== "note");
  const rows = submissions.map((submission, index) => {
    const row: DataRow = { _id: index + 1, _anomalies: [], _flags: [] };
    for (const question of questions) {
      const value = submission.answers[question.name];
      if (value === null || value === undefined) row[question.name] = null;
      else if (Array.isArray(value)) row[question.name] = value.join(" ");
      else if (typeof value === "object") row[question.name] = `${value.lat} ${value.lng}${value.accuracy ? ` ${value.accuracy}` : ""}`;
      else if (question.type === "integer" || question.type === "decimal") {
        const number = typeof value === "number" ? value : Number(String(value).replace(",", "."));
        row[question.name] = Number.isFinite(number) ? number : String(value);
      } else row[question.name] = value;
    }
    row._submission_id = submission.id;
    if (submission.caseCode) row._patient = submission.caseCode;
    row._enumerator = enumeratorNames[submission.enumeratorId] ?? submission.enumeratorId;
    if (supervisorOf) row._supervisor = supervisorOf[submission.enumeratorId] ?? null;
    row._submitted_at = submission.completedAt.slice(0, 10);
    row._form_version = `v${submission.version}`;
    return row;
  });
  return tableFromRows(rows);
}
