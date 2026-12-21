/**
 * Renvoi d'une fiche déjà confirmée par le serveur (ADR 0030), sans doublon : la fiche
 * garde son identifiant. Même contenu → le serveur répond « déjà reçue » ; contenu
 * corrigé → il enregistre une révision de LA MÊME fiche (l'ancienne est conservée).
 * Fonctions pures : l'écriture sur le téléphone reste dans l'écran.
 */
import { canonicalJson } from "@/lib/collect/form";
import type { LocalRecord } from "@/lib/collect/client/db";

/** Renvoyer telle quelle (même empreinte) : repart au prochain « Envoyer ». */
export function markForResend(record: LocalRecord): LocalRecord {
  if (record.status !== "sent" || !record.checksum) return record;
  return { ...record, status: "ready", lastError: undefined, updatedAt: new Date().toISOString() };
}

/** Rouvrir pour corriger : la version confirmée est mise de côté. */
export function reopenForCorrection(record: LocalRecord): LocalRecord {
  if (record.status !== "sent" || !record.checksum || !record.completedAt) return record;
  return {
    ...record,
    status: "draft",
    position: 0,
    updatedAt: new Date().toISOString(),
    sentVersion: {
      answers: record.answers,
      checksum: record.checksum,
      completedAt: record.completedAt,
      sentAt: record.sentAt,
      serverStatus: record.serverStatus,
      revision: record.revision,
    },
  };
}

/** Abandonner la correction : la fiche redevient celle que le serveur a confirmée. */
export function cancelCorrection(record: LocalRecord): LocalRecord {
  const sent = record.sentVersion;
  if (!sent) return record;
  return {
    ...record,
    status: "sent",
    answers: sent.answers,
    checksum: sent.checksum,
    completedAt: sent.completedAt,
    sentAt: sent.sentAt,
    serverStatus: sent.serverStatus,
    revision: sent.revision,
    position: 0,
    lastError: undefined,
    sentVersion: undefined,
    updatedAt: new Date().toISOString(),
  };
}

/** Correction terminée sans aucune réponse changée : on reprend l'empreinte confirmée. */
export function unchangedCorrection(record: LocalRecord): boolean {
  return !!record.sentVersion && canonicalJson(record.answers) === canonicalJson(record.sentVersion.answers);
}
