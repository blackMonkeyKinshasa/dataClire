/**
 * Quotas de fiches (ADR 0030) : calculs partagés par le téléphone et l'écran chercheur.
 * La base fait foi (déclencheurs) ; ces fonctions servent l'affichage et les contrôles
 * avant envoi, pour un message clair sans aller-retour.
 */

export type QuotaState = "none" | "progress" | "reached" | "over";

/** Où en est une personne (ou une équipe) face à son quota. */
export function quotaState(count: number, quota: number | null | undefined): QuotaState {
  if (!quota) return "none";
  if (count > quota) return "over";
  if (count === quota) return "reached";
  return "progress";
}

/** Fiches encore attendues (0 si atteint ou dépassé, null sans quota). */
export function quotaLeft(count: number, quota: number | null | undefined): number | null {
  if (!quota) return null;
  return Math.max(quota - count, 0);
}

/**
 * Part du quota d'équipe pas encore donnée aux enquêteurs (null sans quota d'équipe).
 * `except` : l'enquêteur dont on modifie le quota (sa valeur actuelle ne compte pas).
 */
export function teamQuotaRoom(teamQuota: number | null | undefined, members: Array<{ id: string; quota?: number | null }>, except?: string): number | null {
  if (!teamQuota) return null;
  const given = members.reduce((sum, member) => sum + (member.id === except ? 0 : (member.quota ?? 0)), 0);
  return Math.max(teamQuota - given, 0);
}

/** Saisie d'un quota : vide = aucun ; sinon entier de 1 à 10 000 000. */
export function parseQuota(value: string): { ok: true; quota: number | null } | { ok: false } {
  const text = value.trim().replace(/[\s\u00a0\u202f]/g, "");
  if (!text) return { ok: true, quota: null };
  if (!/^\d+$/.test(text)) return { ok: false };
  const quota = Number(text);
  return quota >= 1 && quota <= 10_000_000 ? { ok: true, quota } : { ok: false };
}
