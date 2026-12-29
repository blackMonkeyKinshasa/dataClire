import { DEMO_PROJECT_ID } from "@/lib/auth/account";
import type { WorkbenchTab } from "@/types";

/** Modules présentés à l'accueil et étape du projet que chacun ouvre. */
export const MODULE_TABS = {
  import: "import",
  dictionnaire: "codebook",
  calculs: "rules",
  exploration: "eda",
  scripts: "script",
  rapports: "report",
} as const satisfies Record<string, WorkbenchTab>;

export type ModuleKey = keyof typeof MODULE_TABS;

export function moduleTab(value: string | null | undefined): WorkbenchTab {
  return value && Object.hasOwn(MODULE_TABS, value) ? MODULE_TABS[value as ModuleKey] : "eda";
}

/** Page d'aiguillage d'un module ; sans compte, la connexion d'abord, puis le module. */
export function moduleHref(module: ModuleKey, signedOut: boolean) {
  const path = `/app/module?m=${module}`;
  return signedOut ? `/login?next=${encodeURIComponent(path)}` : path;
}

const LAST_PROJECT_KEY = "moko.last-project";

export function rememberLastProject(id: string) {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, id);
  } catch {
    // Stockage indisponible : on prendra le projet modifié en dernier.
  }
}

export function lastProjectId() {
  try {
    return window.localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

/**
 * Projet courant : le dernier ouvert, sinon le dernier modifié. Le projet de démonstration,
 * fourni d'office, n'est pas un projet de la personne.
 */
export function currentProject<T extends { id: string; updatedAt: string }>(projects: T[], lastId: string | null): T | null {
  const own = projects.filter((project) => project.id !== DEMO_PROJECT_ID);
  return own.find((project) => project.id === lastId) ?? own.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}
