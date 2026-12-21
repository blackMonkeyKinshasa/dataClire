import type { CloudLink, Project } from "@/types";

/**
 * État de travail d'un projet cloud (ADR 0028) : tout ce qu'il faut pour reprendre le
 * projet ailleurs, sans aucune ligne de données (le RAW est un CSV à part) ni ce qui se
 * recalcule (`clean`) ou ne vaut que sur cet appareil (identifiant local, historique
 * d'annulation détaillé).
 */
export const WORKSPACE_KEYS = [
  "name",
  "discipline",
  "researchType",
  "description",
  "createdAt",
  "updatedAt",
  "dataset",
  "codebook",
  "rules",
  "derived",
  "joins",
  "appliedEngines",
  "patches",
  "transforms",
  "imputations",
  "remote",
  "auditLog",
  "exportHistory",
  "outlierMethod",
  "zThreshold",
  "iqrK",
  "report",
] as const satisfies ReadonlyArray<keyof Project>;

export type WorkspaceKey = (typeof WORKSPACE_KEYS)[number];
export type WorkspaceState = Partial<Pick<Project, WorkspaceKey>>;

/** Ordre des clés fixe : même projet = même texte = même empreinte. */
export function workspaceState(project: Project): WorkspaceState {
  const state: Record<string, unknown> = {};
  for (const key of WORKSPACE_KEYS) {
    if (project[key] !== undefined) state[key] = project[key];
  }
  return state as WorkspaceState;
}

/** Applique un état venu du cloud (clés connues seulement) sur un projet local. */
export function applyWorkspaceState(project: Project, state: unknown): Project {
  if (!state || typeof state !== "object" || Array.isArray(state)) return project;
  const source = state as Record<string, unknown>;
  const next: Record<string, unknown> = { ...project };
  for (const key of WORKSPACE_KEYS) {
    if (key in source) next[key] = source[key];
  }
  for (const key of ["codebook", "rules", "auditLog", "exportHistory"] as const) {
    if (!Array.isArray(next[key])) next[key] = project[key];
  }
  return next as unknown as Project;
}

export type CloudSyncState = "local" | "saved" | "pending" | "saving" | "offline" | "behind" | "conflict" | "readonly" | "unavailable" | "error";

/** État affiché quand aucun envoi n'est en cours : comparé à la dernière empreinte envoyée. */
export function restingState(project: Pick<Project, "storage" | "cloud">, contentHash: string | null): CloudSyncState {
  if (project.storage !== "cloud" || !project.cloud) return "local";
  if (!project.cloud.contentHash || !contentHash) return "pending";
  return project.cloud.contentHash === contentHash ? "saved" : "pending";
}

/** Lien cloud après un enregistrement réussi. */
export function linkAfterSave(link: CloudLink, saved: { revision: number; savedAt: string; contentHash: string; rawSha: string; rawPath: string }): CloudLink {
  return { ...link, revision: saved.revision, syncedAt: saved.savedAt, contentHash: saved.contentHash, rawSha: saved.rawSha, rawPath: saved.rawPath };
}
