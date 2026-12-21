import { APP_PERSIST_KEY } from "@/lib/brand";

/** Espace d'avant le cloisonnement (et espace unique du mode local sans compte). */
export const LEGACY_WORKSPACE = APP_PERSIST_KEY;

/**
 * Espaces locaux (ADR 0028) : avec les comptes cloud, chaque compte a sa propre clé de
 * persistance dans le navigateur, et la page déconnectée un espace « invité » vide.
 * En mode local (sans compte), la clé historique reste la seule.
 */
export function workspaceName(userId: string | null | undefined, cloudAccounts: boolean): string {
  if (!cloudAccounts) return LEGACY_WORKSPACE;
  return userId ? `${APP_PERSIST_KEY}:u:${userId}` : `${APP_PERSIST_KEY}:guest`;
}

/**
 * L'espace d'avant le cloisonnement revient au compte qui y était connecté, ou au premier
 * compte qui se connecte s'il n'avait pas de propriétaire cloud (profil local).
 */
export function ownsLegacyWorkspace(state: unknown, userId: string): boolean {
  if (!state || typeof state !== "object") return false;
  const user = (state as { user?: { id?: unknown; email?: unknown } | null }).user;
  if (!user) return true;
  if (user.id === userId) return true;
  return user.email === "local@dataclira.demo";
}
