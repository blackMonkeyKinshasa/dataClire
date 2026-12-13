/** Objets échangés entre l'espace superviseur, l'application enquêteur et le serveur. */
import type { Answers, SurveyForm } from "@/lib/collect/form";

export type SurveyStatus = "draft" | "open" | "closed";

export interface SurveyVersion {
  version: number;
  publishedAt: string;
  form: SurveyForm;
}

export interface Survey {
  id: string;
  title: string;
  description: string;
  status: SurveyStatus;
  /** Questionnaire en cours de rédaction (pas encore vu par les enquêteurs). */
  draft: SurveyForm;
  /** Versions publiées, la plus récente en dernier. Jamais modifiées après publication. */
  versions: SurveyVersion[];
  createdAt: string;
  updatedAt: string;
}

/** Enquêteur tel que le superviseur le voit (jamais le code d'accès en clair). */
export interface EnumeratorInfo {
  id: string;
  name: string;
  phone?: string;
  surveyIds: string[];
  active: boolean;
  createdAt: string;
  /** Deux derniers caractères du code, pour l'aider à le retrouver. */
  codeHint: string;
  lastSeenAt?: string;
}

export interface Submission {
  id: string;
  surveyId: string;
  version: number;
  enumeratorId: string;
  answers: Answers;
  startedAt: string;
  completedAt: string;
  receivedAt: string;
  checksum: string;
  /** « ok » : conforme ; « review » : reçue mais à vérifier (jamais rejetée ni perdue). */
  status: "ok" | "review";
  issues?: Array<{ question: string; issue: string }>;
}

/** Ce que l'application enquêteur reçoit : le questionnaire publié à jour. */
export interface AssignedForm {
  surveyId: string;
  title: string;
  description: string;
  version: number;
  publishedAt: string;
  form: SurveyForm;
  status: SurveyStatus;
}

/** Fiche envoyée par le téléphone. */
export interface OutgoingSubmission {
  id: string;
  surveyId: string;
  version: number;
  answers: Answers;
  startedAt: string;
  completedAt: string;
  checksum: string;
}

/** Accusé de réception, fiche par fiche. */
export interface SubmissionAck {
  id: string;
  status: "stored" | "duplicate" | "review" | "rejected";
  /** Raison d'un refus (la fiche reste alors sur le téléphone). */
  reason?: string;
}
