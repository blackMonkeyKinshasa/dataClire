/**
 * Rythme des téléphones (ADR 0033). À l'échelle d'un recensement, des dizaines de
 * milliers de téléphones retrouvent le réseau au même moment (fin de journée, retour
 * d'une antenne) : chacun attend un délai tiré au hasard pour ne pas arriver en même
 * temps que les autres. Fonctions pures, testées dans `pacing.test.ts`.
 */

/** Mise à jour automatique des questionnaires : toutes les 1 à 3 minutes, au hasard. */
export function autoSyncDelay(random = Math.random): number {
  return Math.round(60_000 + random() * 120_000);
}

/** Retour du réseau : attente de 2 à 30 secondes avant de contacter le serveur. */
export function onlineDelay(random = Math.random): number {
  return Math.round(2_000 + random() * 28_000);
}

/**
 * Nouvel essai d'envoi quand le serveur est occupé : 30 s, 1 min, 2 min… jusqu'à 15 min,
 * chaque fois entre la moitié et une fois et demie (« gigue »).
 */
export function retryDelay(attempt: number, random = Math.random): number {
  const base = Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, Math.min(attempt, 10)));
  return Math.round(base * (0.5 + random()));
}

/** Erreur du serveur qui veut dire « occupé, réessayez plus tard » (rien n'est perdu). */
export function isBusy(code: string | undefined): boolean {
  return code === "busy";
}
