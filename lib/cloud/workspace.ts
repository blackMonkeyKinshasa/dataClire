"use client";

import { rawCsv, sha256Hex } from "@/lib/cloud/projects";
import { linkAfterSave, workspaceState } from "@/lib/cloud/workspace-state";
import type { ColumnarTable } from "@/lib/engine/table";
import { createClient } from "@/lib/supabase/client";
import type { CloudLink, Project } from "@/types";

/** Échec d'enregistrement, classé pour l'affichage (ADR 0028). */
export class WorkspaceSyncError extends Error {
  constructor(
    readonly kind: "offline" | "conflict" | "readonly" | "unavailable" | "error",
    message?: string,
  ) {
    super(message ?? kind);
  }
}

function classify(error: unknown): WorkspaceSyncError {
  if (error instanceof WorkspaceSyncError) return error;
  const value = error as { code?: string; message?: string; statusCode?: string | number; name?: string } | null;
  const code = value?.code ?? "";
  const message = value?.message ?? String(error);
  if ((typeof navigator !== "undefined" && !navigator.onLine) || value?.name === "TypeError" || /failed to fetch|network|load failed/i.test(message)) {
    return new WorkspaceSyncError("offline", message);
  }
  if (code === "PGRST205" || code === "42P01") return new WorkspaceSyncError("unavailable", message);
  if (code === "42501" || String(value?.statusCode) === "403") return new WorkspaceSyncError("readonly", message);
  if (code === "23505") return new WorkspaceSyncError("conflict", message);
  return new WorkspaceSyncError("error", message);
}

async function textHash(text: string) {
  return sha256Hex(new Blob([text]));
}

/** Empreinte de l'état de travail (comparée à `cloud.contentHash`). */
export async function workspaceHash(project: Project) {
  return textHash(JSON.stringify(workspaceState(project)));
}

/** Le travail ou le RAW diffère de ce qui a été envoyé en dernier. */
export async function hasUnsentChanges(project: Project): Promise<boolean> {
  const link = project.cloud;
  if (!link?.contentHash || !link.rawSha) return true;
  if ((await workspaceHash(project)) !== link.contentHash) return true;
  return (await rawFile(project)).sha !== link.rawSha;
}

/** Empreinte du CSV RAW courant (mise en cache par table). */
export async function rawSha(project: Project) {
  return (await rawFile(project)).sha;
}

/** CSV et empreinte du RAW, calculés une fois par table (identité). */
const rawFiles = new WeakMap<ColumnarTable, Promise<{ blob: Blob; sha: string }>>();
function rawFile(project: Project) {
  let file = rawFiles.get(project.raw);
  if (!file) {
    const blob = rawCsv(project);
    file = sha256Hex(blob).then((sha) => ({ blob, sha }));
    rawFiles.set(project.raw, file);
  }
  return file;
}

/**
 * Enregistre le travail du projet dans le cloud : le CSV RAW s'il a changé (nouveau
 * fichier, jamais d'écrasement), puis l'état de travail. `force` écrase la version du
 * cloud même si un autre appareil l'a modifiée depuis la dernière lecture.
 */
export async function saveWorkspace(project: Project, options: { force?: boolean } = {}): Promise<CloudLink> {
  const link = project.cloud;
  if (!link) throw new WorkspaceSyncError("error", "not a cloud project");
  try {
    const supabase = createClient();
    const state = workspaceState(project);
    const json = JSON.stringify(state);
    const contentHash = await textHash(json);

    const raw = await rawFile(project);
    let rawPath = link.rawPath;
    if (raw.sha !== link.rawSha || !rawPath) {
      rawPath = `org/${link.orgId}/projects/${link.projectId}/datasets/${link.datasetId}/raw/${raw.sha}.csv`;
      const upload = await supabase.storage.from("datasets").upload(rawPath, raw.blob, { contentType: "text/csv", upsert: false });
      // Même contenu déjà présent (premier envoi ADR 0012, autre appareil) : rien à refaire.
      const status = (upload.error as { statusCode?: string | number } | null)?.statusCode;
      if (upload.error && String(status) !== "409" && !/exists|duplicate/i.test(upload.error.message)) throw upload.error;
    }

    const values = { state, raw_path: rawPath, raw_sha256: raw.sha, row_count: project.raw.rowCount };
    let row: { revision: number; saved_at: string } | null;
    if (link.revision == null && !options.force) {
      const insert = await supabase
        .from("project_workspaces")
        .insert({ project_id: link.projectId, org_id: link.orgId, ...values })
        .select("revision, saved_at")
        .single();
      if (insert.error) throw insert.error;
      row = insert.data;
    } else {
      let query = supabase.from("project_workspaces").update(values).eq("project_id", link.projectId);
      if (!options.force && link.revision != null) query = query.eq("revision", link.revision);
      const update = await query.select("revision, saved_at").maybeSingle();
      if (update.error) throw update.error;
      row = update.data;
      if (!row && options.force) {
        const insert = await supabase
          .from("project_workspaces")
          .insert({ project_id: link.projectId, org_id: link.orgId, ...values })
          .select("revision, saved_at")
          .single();
        if (insert.error) throw insert.error;
        row = insert.data;
      }
    }
    // Aucune ligne : un autre appareil a enregistré depuis, ou le droit d'écrire manque
    // (RLS masque la ligne à la mise à jour sans erreur).
    if (!row) {
      const current = await supabase.from("project_workspaces").select("revision").eq("project_id", link.projectId).maybeSingle();
      const sameRevision = current.data && current.data.revision === link.revision;
      throw new WorkspaceSyncError(sameRevision || options.force ? "readonly" : "conflict");
    }
    return linkAfterSave(link, { revision: row.revision, savedAt: row.saved_at, contentHash, rawSha: raw.sha, rawPath });
  } catch (error) {
    throw classify(error);
  }
}

export type RemoteWorkspace = {
  projectId: string;
  revision: number;
  state: unknown;
  rawPath: string | null;
  rawSha: string | null;
  rowCount: number | null;
  savedAt: string;
};

/** Révisions des projets cloud (une requête), pour repérer ce qui a changé ailleurs. */
export async function remoteRevisions(projectIds: string[]): Promise<Map<string, { revision: number; savedAt: string }>> {
  const result = new Map<string, { revision: number; savedAt: string }>();
  if (!projectIds.length) return result;
  try {
    const { data, error } = await createClient().from("project_workspaces").select("project_id, revision, saved_at").in("project_id", projectIds);
    if (error) throw error;
    for (const row of data ?? []) result.set(row.project_id as string, { revision: row.revision as number, savedAt: row.saved_at as string });
    return result;
  } catch (error) {
    throw classify(error);
  }
}

export async function loadWorkspace(projectId: string): Promise<RemoteWorkspace | null> {
  try {
    const { data, error } = await createClient()
      .from("project_workspaces")
      .select("project_id, revision, state, raw_path, raw_sha256, row_count, saved_at")
      .eq("project_id", projectId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      projectId: data.project_id,
      revision: data.revision,
      state: data.state,
      rawPath: data.raw_path,
      rawSha: data.raw_sha256,
      rowCount: data.row_count,
      savedAt: data.saved_at,
    };
  } catch (error) {
    const failure = classify(error);
    // Base pas encore à jour : on retombe sur le seul RAW (ADR 0012).
    if (failure.kind === "unavailable") return null;
    throw failure;
  }
}
