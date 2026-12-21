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
  /** Pseudonyme repris dans les données à la place du nom (ENQ-XXXX, jamais modifié). */
  pseudonym?: string;
  phone?: string;
  surveyIds: string[];
  active: boolean;
  createdAt: string;
  /** Deux derniers caractères du code, pour l'aider à le retrouver. */
  codeHint: string;
  lastSeenAt?: string;
  /** Superviseur choisi par l'organisation (collecte cloud, ADR 0020) ; null = aucun. */
  supervisorId?: string | null;
}

/**
 * Équipes d'une enquête (mode cloud, ADR 0019) : ses superviseurs, l'équipe de chaque
 * enquêteur attribué (`supervisorId` nul = sans superviseur) et les fiches reçues.
 */
export interface SurveyTeams {
  /** `quota` : fiches attendues de toute l'équipe (ADR 0030) ; absent = aucun. */
  supervisors: Array<{ id: string; name: string; pseudonym?: string; active: boolean; quota?: number }>;
  /** `quota` : fiches attendues de l'enquêteur ; absent = aucun. */
  members: Array<{ agentId: string; supervisorId: string | null; quota?: number }>;
  progress: Record<string, { submissions: number; review: number; lastReceivedAt?: string }>;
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
  /** Révision (ADR 0030) : 1 à la réception, +1 à chaque correction renvoyée par l'enquêteur. */
  revision?: number;
  revisedAt?: string;
  /** Zone de la fiche (recensement, ADR 0032) : chemin de codes, ex. « KN/LIM/03 ». */
  zonePath?: string;
}

export type QueryStatus = "open" | "answered" | "accepted" | "cancelled";

/**
 * Demande de correction d'une fiche (mode cloud). La fiche reçue ne change jamais :
 * les corrections validées (« accepted ») s'appliquent par-dessus.
 */
export interface SubmissionQuery {
  id: string;
  submissionId: string;
  fields: string[];
  message: string;
  /** Enquêteur chargé de la correction. */
  agentId: string | null;
  status: QueryStatus;
  corrections: Answers;
  responseNote: string;
  answeredBy: string | null;
  answeredAt: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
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
  /** Quota de l'enquêteur dans cette enquête (ADR 0030, mode cloud) ; absent = aucun. */
  quota?: number;
  /** Fiches déjà reçues par le serveur pour cet enquêteur (mode cloud). */
  received?: number;
  /**
   * Zones où l'enquêteur saisit (recensement, ADR 0032) : les plus fines sous les zones
   * qui lui sont confiées. Absent ou vide : la fiche n'a pas de zone.
   */
  zones?: Array<{ id: string; path: string; label: string }>;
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
  /** Révision en vigueur côté serveur (renvoi d'une fiche déjà reçue, ADR 0030). */
  revision?: number;
}

/** Signalement du terrain vu par le chercheur (ADR 0022). */
export interface SurveyFieldReport {
  id: string;
  kind: string;
  message: string;
  status: "open" | "seen" | "resolved";
  note: string;
  createdAt: string;
  handledAt?: string;
  agentName: string;
  agentPseudonym?: string;
  supervisorName?: string;
  handledBySupervisor?: string;
}
