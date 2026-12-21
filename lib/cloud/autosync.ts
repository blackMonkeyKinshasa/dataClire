"use client";

import { create } from "zustand";
import { downloadRaw } from "@/lib/cloud/projects";
import { applyWorkspaceState, type CloudSyncState } from "@/lib/cloud/workspace-state";
import { hasUnsentChanges, loadWorkspace, rawSha, remoteRevisions, saveWorkspace, workspaceHash, WorkspaceSyncError } from "@/lib/cloud/workspace";
import { parseFileInWorker } from "@/lib/engine/client";
import { effectiveLimits } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";
import type { CloudLink, Project } from "@/types";

/**
 * Enregistrement automatique des projets cloud (ADR 0028) : quelques secondes après la
 * dernière modification, l'état de travail (et le RAW s'il a changé) part dans le cloud.
 * Hors réseau, l'envoi attend le retour de la connexion ; un projet modifié ailleurs
 * n'est jamais écrasé sans le demander.
 */

export type ProjectSync = { state: CloudSyncState; at?: string; remoteAt?: string };

export const useCloudSync = create<{ byProject: Record<string, ProjectSync> }>(() => ({ byProject: {} }));

const SAVE_DELAY_MS = 3000;
const REMOTE_CHECK_MS = 5 * 60 * 1000;
const RETRY_MS = 60 * 1000;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const running = new Set<string>();
const seen = new Map<string, Project>();
let installed = false;

function setSync(id: string, value: ProjectSync | null) {
  const next = { ...useCloudSync.getState().byProject };
  if (value) next[id] = value;
  else delete next[id];
  useCloudSync.setState({ byProject: next });
}

function syncOf(id: string) {
  return useCloudSync.getState().byProject[id];
}

function find(id: string) {
  return useAppStore.getState().projects.find((project) => project.id === id);
}

function isCloud(project: Project | undefined): project is Project & { cloud: CloudLink } {
  return !!project && project.storage === "cloud" && !!project.cloud;
}

/** RAW absent de cet appareil (stockage effacé) : ne jamais l'envoyer à la place du vrai. */
function rawMissing(project: Project) {
  return !project.raw || (project.raw.rowCount === 0 && project.dataset.rowCount > 0);
}

/** Remplace le lien cloud sans toucher à l'historique ni à la date de modification. */
function setLink(id: string, link: CloudLink) {
  useAppStore.setState((state) => ({
    projects: state.projects.map((project) => (project.id === id ? { ...project, cloud: link } : project)),
  }));
  // Le changement de lien lui-même ne demande pas de nouvel envoi.
  const current = find(id);
  if (current) seen.set(id, current);
}

function schedule(id: string, delay = SAVE_DELAY_MS) {
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      void saveNow(id);
    }, delay),
  );
}

/** Enregistre maintenant ; `force` écrase la version du cloud (conflit choisi par l'utilisateur). */
export async function saveNow(id: string, options: { force?: boolean } = {}) {
  if (running.has(id)) {
    schedule(id, 1000);
    return;
  }
  const project = find(id);
  if (!isCloud(project) || !useAppStore.getState().hydrated) return;
  const current = syncOf(id)?.state;
  if (!options.force && (current === "conflict" || current === "behind" || current === "readonly" || current === "unavailable")) {
    // Rien d'envoyé automatiquement : soit l'utilisateur choisit, soit la base manque.
    if (current === "behind" && (await hasUnsentChanges(project))) setSync(id, { ...syncOf(id), state: "conflict" });
    return;
  }
  if (rawMissing(project)) {
    setSync(id, { state: "error" });
    return;
  }
  running.add(id);
  try {
    if (!options.force && !(await hasUnsentChanges(project))) {
      setSync(id, { state: "saved", at: project.cloud.syncedAt });
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSync(id, { state: "offline", at: project.cloud.syncedAt });
      return;
    }
    setSync(id, { state: "saving", at: project.cloud.syncedAt });
    const link = await saveWorkspace(project, options);
    // Modifié pendant l'envoi : le lien est mis à jour sur la version courante, qui
    // repart aussitôt.
    const editedMeanwhile = find(id) !== project;
    setLink(id, link);
    setSync(id, { state: editedMeanwhile ? "pending" : "saved", at: link.syncedAt });
    if (editedMeanwhile) schedule(id, 500);
  } catch (error) {
    const kind = error instanceof WorkspaceSyncError ? error.kind : "error";
    setSync(id, { state: kind, at: project.cloud.syncedAt });
    if (kind === "offline" || kind === "error") schedule(id, RETRY_MS);
  } finally {
    running.delete(id);
  }
}

function scan(projects: Project[]) {
  const alive = new Set<string>();
  for (const project of projects) {
    alive.add(project.id);
    if (!isCloud(project)) {
      if (syncOf(project.id)) setSync(project.id, null);
      continue;
    }
    if (seen.get(project.id) === project) continue;
    seen.set(project.id, project);
    if (!syncOf(project.id)) setSync(project.id, { state: project.cloud.contentHash ? "saved" : "pending", at: project.cloud.syncedAt });
    else if (syncOf(project.id)?.state === "saved") setSync(project.id, { ...syncOf(project.id)!, state: "pending" });
    schedule(project.id);
  }
  for (const id of [...seen.keys()]) {
    if (alive.has(id)) continue;
    seen.delete(id);
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
    setSync(id, null);
  }
}

/** Repère les projets enregistrés depuis un autre appareil. */
export async function checkRemote() {
  const projects = useAppStore.getState().projects.filter(isCloud);
  if (!projects.length || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  let revisions: Awaited<ReturnType<typeof remoteRevisions>>;
  try {
    revisions = await remoteRevisions(projects.map((project) => project.cloud.projectId));
  } catch (error) {
    if (error instanceof WorkspaceSyncError && error.kind === "unavailable") {
      for (const project of projects) setSync(project.id, { state: "unavailable", at: project.cloud.syncedAt });
    }
    return;
  }
  for (const project of projects) {
    const remote = revisions.get(project.cloud.projectId);
    if (!remote || remote.revision <= (project.cloud.revision ?? 0)) continue;
    const changed = await hasUnsentChanges(project);
    setSync(project.id, { state: changed ? "conflict" : "behind", at: project.cloud.syncedAt, remoteAt: remote.savedAt });
  }
}

/** Remplace la copie de cet appareil par la version du cloud (RAW compris s'il a changé). */
export async function pullNow(id: string) {
  const project = find(id);
  if (!isCloud(project)) return;
  const remote = await loadWorkspace(project.cloud.projectId);
  if (!remote) throw new WorkspaceSyncError("unavailable");
  let raw = project.raw;
  if (remote.rawPath && remote.rawSha && remote.rawSha !== (await rawSha(project))) {
    const file = await downloadRaw(remote.rawPath);
    raw = (await parseFileInWorker(file, effectiveLimits(useAppStore.getState().subscription.plan).rows)).table;
  }
  const next = applyWorkspaceState({ ...project, raw }, remote.state);
  const link: CloudLink = {
    ...project.cloud,
    revision: remote.revision,
    syncedAt: remote.savedAt,
    contentHash: await workspaceHash(next),
    rawSha: remote.rawSha ?? project.cloud.rawSha,
    rawPath: remote.rawPath ?? project.cloud.rawPath,
  };
  const pulled = { ...next, cloud: link };
  useAppStore.setState((state) => ({ projects: state.projects.map((item) => (item.id === id ? pulled : item)) }));
  seen.set(id, find(id)!);
  setSync(id, { state: "saved", at: remote.savedAt });
}

/** Résout un conflit en gardant la version de cet appareil. */
export async function keepLocal(id: string) {
  const project = find(id);
  if (!isCloud(project)) return;
  setSync(id, { state: "pending", at: project.cloud.syncedAt });
  await saveNow(id, { force: true });
}

/** Une fois par onglet, quand les comptes cloud sont actifs. */
export function installCloudAutosync() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  useAppStore.subscribe((current, previous) => {
    if (current.projects !== previous.projects) scan(current.projects);
    // Changement de compte : repartir de zéro.
    if (!current.hydrated && previous.hydrated) {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      seen.clear();
      useCloudSync.setState({ byProject: {} });
    }
    if (current.hydrated && !previous.hydrated) {
      scan(current.projects);
      void checkRemote();
    }
  });
  window.addEventListener("online", () => {
    for (const [id, value] of Object.entries(useCloudSync.getState().byProject)) {
      if (value.state === "offline" || value.state === "pending" || value.state === "error") schedule(id, 500);
    }
    void checkRemote();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkRemote();
  });
  setInterval(() => void checkRemote(), REMOTE_CHECK_MS);
  if (useAppStore.getState().hydrated) {
    scan(useAppStore.getState().projects);
    void checkRemote();
  }
}
