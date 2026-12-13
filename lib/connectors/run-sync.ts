/**
 * Synchronisation côté navigateur : télécharge les réponses du formulaire lié,
 * puis les fusionne dans le projet en gardant le travail (voir sync.ts).
 */
import { importRemoteForm, ConnectorRequestError, CONNECTOR_ERROR_FR } from "@/lib/connectors/client";
import { loadCredentials } from "@/lib/connectors/credentials";
import { mergeSyncedTable } from "@/lib/connectors/sync";
import { effectiveLimits } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";
import { tr } from "@/lib/i18n";
import type { ConnectorAccess } from "@/lib/connectors/client";

export type SyncRunResult =
  | { ok: true; added: number; removed: number; total: number; newColumns: string[]; truncated: boolean }
  | { ok: false; error: string; needsAccess?: boolean };

const running = new Set<string>();

export async function runRemoteSync(projectId: string, given?: ConnectorAccess): Promise<SyncRunResult> {
  const state = useAppStore.getState();
  const project = state.projects.find((item) => item.id === projectId);
  const link = project?.remote;
  if (!project || !link) return { ok: false, error: tr("Ce projet n'est pas lié à un formulaire.", "This project is not linked to a form.") };
  if (project.joins?.length) {
    return {
      ok: false,
      error: tr(
        "Projet fusionné avec un autre fichier : la synchronisation remplacerait la fusion. Créez un nouveau projet depuis le formulaire.",
        "Project merged with another file: syncing would replace the merge. Create a new project from the form.",
      ),
    };
  }
  const access = given ?? (await loadCredentials(projectId));
  if (!access) {
    return { ok: false, needsAccess: true, error: tr("Saisissez le jeton pour synchroniser.", "Enter the token to sync.") };
  }
  if (running.has(projectId)) return { ok: false, error: tr("Synchronisation déjà en cours.", "Sync already running.") };
  running.add(projectId);
  try {
    const maxRows = effectiveLimits(state.subscription.plan).rows;
    const data = await importRemoteForm(link.provider, { ...access, server: link.server }, link.formId, maxRows);
    let outcome: ReturnType<typeof mergeSyncedTable> | null = null;
    useAppStore.getState().updateProject(projectId, (current) => {
      outcome = mergeSyncedTable(current, data.table, new Date().toISOString());
      return outcome.ok ? outcome.project : current;
    });
    const result = outcome as ReturnType<typeof mergeSyncedTable> | null;
    if (!result?.ok) return { ok: false, error: tr("Projet fusionné : synchronisation impossible.", "Merged project: cannot sync.") };
    return {
      ok: true,
      added: result.added,
      removed: result.removed,
      total: data.table.rowCount,
      newColumns: result.newColumns,
      truncated: data.truncated,
    };
  } catch (error) {
    const code = error instanceof ConnectorRequestError ? error.message : "upstream";
    return { ok: false, error: CONNECTOR_ERROR_FR[code] ?? CONNECTOR_ERROR_FR.upstream, needsAccess: code === "auth" };
  } finally {
    running.delete(projectId);
  }
}
