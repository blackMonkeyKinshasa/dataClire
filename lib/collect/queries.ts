/**
 * Demandes de correction (mode cloud) : la fiche reçue ne change jamais ; les
 * corrections validées s'appliquent par-dessus, dans l'ordre de validation.
 */
import type { Answers } from "@/lib/collect/form";
import type { Submission, SubmissionQuery } from "@/lib/collect/types";

/** Réponses en vigueur : la fiche, puis chaque correction validée. */
export function effectiveAnswers(answers: Answers, queries: SubmissionQuery[]): Answers {
  return queries
    .filter((query) => query.status === "accepted")
    .toSorted((a, b) => (a.resolvedAt ?? a.updatedAt).localeCompare(b.resolvedAt ?? b.updatedAt))
    .reduce<Answers>((current, query) => ({ ...current, ...query.corrections }), { ...answers });
}

export function queriesBySubmission(queries: SubmissionQuery[]) {
  const map = new Map<string, SubmissionQuery[]>();
  for (const query of queries) map.set(query.submissionId, [...(map.get(query.submissionId) ?? []), query]);
  return map;
}

/** Demande en cours (à corriger ou à valider) d'une fiche. */
export function activeQuery(queries: SubmissionQuery[] | undefined) {
  return queries?.find((query) => query.status === "open" || query.status === "answered");
}

/** Fiches avec les corrections validées (import dans un projet, aperçu). */
export function withCorrections(submissions: Submission[], queries: SubmissionQuery[]): Submission[] {
  if (!queries.length) return submissions;
  const map = queriesBySubmission(queries);
  return submissions.map((submission) => {
    const own = map.get(submission.id);
    return own ? { ...submission, answers: effectiveAnswers(submission.answers, own) } : submission;
  });
}

/** Questions corrigées et validées d'une fiche (pour les signaler à l'affichage). */
export function correctedFields(queries: SubmissionQuery[] | undefined) {
  return new Set((queries ?? []).filter((query) => query.status === "accepted").flatMap((query) => Object.keys(query.corrections)));
}
