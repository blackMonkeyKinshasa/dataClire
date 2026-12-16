/**
 * Élément de lot pour `receive_submissions` (ADR 0010) : la base hache le texte reçu
 * tel quel, il doit donc être exactement celui de `submissionChecksum` (JSON canonique).
 */
import { canonicalJson } from "@/lib/collect/form";
import type { OutgoingSubmission } from "@/lib/collect/types";

export function submissionElement(item: Omit<OutgoingSubmission, "checksum">, checksum: string) {
  return {
    payload: canonicalJson({
      id: item.id,
      surveyId: item.surveyId,
      version: item.version,
      answers: item.answers,
      startedAt: item.startedAt,
      completedAt: item.completedAt,
    }),
    checksum,
    issues: [] as unknown[],
  };
}
