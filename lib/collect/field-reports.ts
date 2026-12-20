/**
 * Signalements de terrain (ADR 0022) : libellés et file d'attente du téléphone.
 *
 * Un signalement écrit hors réseau reste sur le téléphone (localStorage, par personne)
 * et part au retour du réseau ; l'identifiant créé ici (`clientId`) évite les doublons
 * si l'envoi est répété après une coupure.
 */
import type { FieldReportKind, FieldReportStatus } from "@/lib/collect/client/cloud";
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

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const key = (agentId: string) => `dataclira-field-reports:${agentId}`;

export function pendingReports(agentId: string, storage: KeyValue | undefined = globalThis.localStorage): PendingReport[] {
  try {
    const value = JSON.parse(storage?.getItem(key(agentId)) ?? "[]");
    return Array.isArray(value) ? (value as PendingReport[]) : [];
  } catch {
    return [];
  }
}

function save(agentId: string, items: PendingReport[], storage: KeyValue | undefined) {
  if (!storage) return;
  if (items.length) storage.setItem(key(agentId), JSON.stringify(items));
  else storage.removeItem(key(agentId));
}

export function queueReport(agentId: string, report: PendingReport, storage: KeyValue | undefined = globalThis.localStorage) {
  const items = pendingReports(agentId, storage).filter((item) => item.clientId !== report.clientId);
  save(agentId, [...items, report], storage);
}

/**
 * Envoie la file dans l'ordre. Réseau absent : on s'arrête et tout reste. Refus de la
 * base (enquête retirée, message invalide) : le signalement est retiré et rapporté.
 */
export async function flushReports(
  agentId: string,
  send: (report: PendingReport) => Promise<unknown>,
  storage: KeyValue | undefined = globalThis.localStorage,
): Promise<{ sent: number; rejected: PendingReport[]; offline: boolean }> {
  const items = pendingReports(agentId, storage);
  const rejected: PendingReport[] = [];
  let sent = 0;
  let offline = false;
  const left: PendingReport[] = [];
  for (const [index, item] of items.entries()) {
    try {
      await send(item);
      sent += 1;
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "network" || code === "too_many_attempts") {
        offline = code === "network";
        left.push(...items.slice(index));
        break;
      }
      rejected.push(item);
    }
  }
  save(agentId, left, storage);
  return { sent, rejected, offline };
}
