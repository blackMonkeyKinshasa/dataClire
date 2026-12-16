import { isCloudAuthEnabled } from "@/lib/auth/mode";
import type { UserProfile } from "@/types";

/** Identifiant du profil « essai » créé sans compte (ce navigateur seulement). */
export const LOCAL_TRIAL_EMAIL = "local@dataclira.demo";

/** Projet de démonstration fourni d'office : il ne compte pas dans la limite d'essai. */
export const DEMO_PROJECT_ID = "proj_demo_nutrition";

/** Nombre de projets à soi pendant l'essai sans compte (comptes activés). */
export const TRIAL_MAX_PROJECTS = 1;

/** Vrai compte (connexion par code e-mail ou Google), pas l'essai local ni une session anonyme. */
export function hasCloudAccount(user: Pick<UserProfile, "email"> | null | undefined) {
  return isCloudAuthEnabled() && Boolean(user?.email) && user?.email !== LOCAL_TRIAL_EMAIL;
}

/**
 * Essai sans compte : seulement quand les comptes sont activés (sinon l'application
 * entière fonctionne en local, sans limite).
 */
export function isTrial(user: Pick<UserProfile, "email"> | null | undefined) {
  return isCloudAuthEnabled() && !hasCloudAccount(user);
}

export function ownProjectCount(projects: { id: string }[]) {
  return projects.filter((project) => project.id !== DEMO_PROJECT_ID).length;
}

export function isOverTrialLimit(user: Pick<UserProfile, "email"> | null | undefined, projects: { id: string }[]) {
  return isTrial(user) && ownProjectCount(projects) >= TRIAL_MAX_PROJECTS;
}
