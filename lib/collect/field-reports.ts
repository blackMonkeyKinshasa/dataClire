/**
 * Signalements de terrain (ADR 0022) : libellés et file d'attente du téléphone.
 *
 * Un signalement écrit hors réseau reste sur le téléphone (localStorage, par personne)
 * et part au retour du réseau ; l'identifiant créé ici (`clientId`) évite les doublons
 * si l'envoi est répété après une coupure.
 */
import type { FieldReportKind, FieldReportStatus } from "@/lib/collect/client/cloud";
import { createOutbox, type KeyValue } from "@/lib/collect/outbox";
import { tr } from "@/lib/i18n";

export function reportKindLabel(kind: FieldReportKind | string): string {
  switch (kind) {
    case "refusal":
      return tr("Refus de participer", "Refusal to take part");
    case "absent":
      return tr("Personne ou ménage absent", "Person or household absent");
    case "access":
      return tr("Accès impossible (route, distance)", "No access (road, distance)");
    case "safety":
      return tr("Sécurité", "Safety");
    case "questionnaire":
      return tr("Problème de questionnaire", "Questionnaire problem");
    case "equipment":
      return tr("Matériel (téléphone, balance, toise…)", "Equipment (phone, scale, board…)");
    default:
      return tr("Autre remarque", "Other remark");
  }
}

export function reportStatusLabel(status: FieldReportStatus | string): string {
  switch (status) {
    case "seen":
      return tr("Vu", "Seen");
    case "resolved":
      return tr("Réglé", "Resolved");
    default:
      return tr("Nouveau", "New");
  }
}

/** Ton du badge d'état (toujours avec le mot : jamais la couleur seule). */
export function reportStatusTone(status: FieldReportStatus | string): "amber" | "cyan" | "emerald" {
  return status === "resolved" ? "emerald" : status === "seen" ? "cyan" : "amber";
}

export interface PendingReport {
  clientId: string;
  surveyId: string;
  surveyTitle: string;
  kind: FieldReportKind;
  message: string;
  createdAt: string;
}

const outbox = createOutbox<PendingReport>("dataclira-field-reports");

export function pendingReports(agentId: string, storage?: KeyValue): PendingReport[] {
  return outbox.list(agentId, storage);
}

export function queueReport(agentId: string, report: PendingReport, storage?: KeyValue) {
  outbox.add(agentId, report, storage);
}

export function flushReports(agentId: string, send: (report: PendingReport) => Promise<unknown>, storage?: KeyValue) {
  return outbox.flush(agentId, send, storage);
}
