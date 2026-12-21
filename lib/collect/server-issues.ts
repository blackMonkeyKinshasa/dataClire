import { tr } from "@/lib/i18n";

/**
 * Raisons « à vérifier » posées par le serveur à la réception d'une fiche, en clair
 * pour le chercheur. Les autres indices sont des contrôles de question (nom : code).
 */
export function serverIssueLabel(issue: { question: string; issue: string }): string {
  switch (issue.issue) {
    case "over_quota":
      return tr("au-delà du quota de l'enquêteur", "beyond the enumerator's quota");
    case "team_over_quota":
      return tr("au-delà du quota de l'équipe", "beyond the team quota");
    case "resubmitted":
      return tr("corrigée et renvoyée par l'enquêteur", "corrected and sent again by the enumerator");
    case "unknown_version":
      return tr("version du questionnaire inconnue", "unknown questionnaire version");
    case "survey_closed":
      return tr("reçue après la fermeture de l'enquête", "received after the survey was closed");
    case "unknown_zone":
      return tr("zone inconnue du découpage", "area not in the census areas");
    case "zone_not_assigned":
      return tr("zone hors du territoire de l'enquêteur", "area outside the enumerator's territory");
    case "not_assigned":
      return tr("enquête plus attribuée à l'enquêteur", "survey no longer assigned to the enumerator");
    default:
      return `${issue.question} : ${issue.issue}`;
  }
}
