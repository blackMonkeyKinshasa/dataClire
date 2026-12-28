"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cloud, CloudUpload, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { parseFileInWorker } from "@/lib/engine/client";
import { researchTypeMeta, DEFAULT_RESEARCH_TYPE } from "@/lib/engine/research-types";
import {
  canWriteTo,
  downloadRaw,
  listCloudProjects,
  loadCloudContext,
  sendProjectToCloud,
  type CloudContext,
  type CloudProjectSummary,
} from "@/lib/cloud/projects";
import { effectiveLimits } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";
import { loadWorkspace, workspaceHash } from "@/lib/cloud/workspace";
import { applyWorkspaceState } from "@/lib/cloud/workspace-state";
import { formatDateTime } from "@/lib/utils";
import { formatNumber, tr } from "@/lib/i18n";
import type { CloudLink, Project } from "@/types";

/** Contexte cloud partagé par la page (null = pas de compte : tout reste local). */
export function useCloudContext() {
  const [context, setContext] = useState<CloudContext | null>(null);
  useEffect(() => {
    loadCloudContext().then(setContext).catch(() => setContext(null));
  }, []);
  return context;
}

/** Bouton « Envoyer dans le cloud » pour un projet resté local. */
export function SendToCloudButton({ project, context }: { project: Project; context: CloudContext | null }) {
  const [pending, setPending] = useState(false);
  const writable = context?.orgs.filter(canWriteTo) ?? [];
  // Budget déjà ouvert : même espace, pour garder un seul projet cloud.
  const org = writable.find((item) => item.id === project.budget?.orgId) ?? writable[0];
  if (!org || project.storage === "cloud") return null;

  async function send() {
    if (!org) return;
    setPending(true);
    try {
      await sendProjectToCloud(project.id, org);
      toast.success(tr(`« ${project.name} » est maintenant dans le cloud.`, `“${project.name}” is now in the cloud.`));
    } catch {
      toast.error(tr("Envoi impossible. Vérifiez la connexion et vos droits.", "Upload failed. Check the connection and your rights."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      tip={tr(`Enregistrer ce projet dans « ${org.kind === "personal" ? "Espace personnel" : org.name} » pour le retrouver sur un autre ordinateur`, `Save this project to “${org.name}” to open it on another computer`)}
      onClick={() => void send()}
    >
      <CloudUpload className="size-4" aria-hidden />
      {pending ? tr("Envoi…", "Uploading…") : tr("Cloud", "Cloud")}
    </Button>
  );
}

/** Projets du cloud qui ne sont pas encore sur cet appareil. */
export function CloudOnlyProjects({ context }: { context: CloudContext | null }) {
  const router = useRouter();
  const projects = useAppStore((state) => state.projects);
  const createProject = useAppStore((state) => state.createProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [items, setItems] = useState<CloudProjectSummary[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (!context) return;
    listCloudProjects().then(setItems).catch(() => setItems([]));
  }, [context]);

  if (!context || !items) return null;
  const local = new Set(projects.flatMap((project) => [project.cloud?.projectId, project.budget?.projectId]).filter(Boolean));
  const remoteOnly = items.filter((item) => !local.has(item.projectId));
  if (!remoteOnly.length) return null;

  async function open(item: CloudProjectSummary) {
    if (!item.dataset?.path || !item.dataset.versionId) return;
    setOpening(item.projectId);
    try {
      // Travail enregistré (ADR 0028) : RAW courant + dictionnaire, règles, corrections…
      const workspace = await loadWorkspace(item.projectId);
      const file = await downloadRaw(workspace?.rawPath ?? item.dataset.path);
      const parsed = await parseFileInWorker(file, effectiveLimits(plan).rows);
      const result = createProject({
        name: item.name,
        discipline: item.discipline ?? researchTypeMeta(DEFAULT_RESEARCH_TYPE).discipline,
        description: item.description ?? "",
        table: parsed.table,
        codebook: parsed.codebook,
        source: "csv",
        filename: item.dataset.filename ?? file.name,
        truncateToLimit: true,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const restored = workspace ? applyWorkspaceState(result.project, workspace.state) : result.project;
      const cloud: CloudLink = {
        orgId: item.orgId,
        orgName: item.orgName,
        projectId: item.projectId,
        datasetId: item.dataset!.id,
        versionId: item.dataset!.versionId!,
        syncedAt: workspace?.savedAt ?? new Date().toISOString(),
        ...(workspace
          ? {
              revision: workspace.revision,
              contentHash: await workspaceHash(restored),
              rawSha: workspace.rawSha ?? undefined,
              rawPath: workspace.rawPath ?? undefined,
            }
          : {}),
      };
      // Remplacement direct (pas updateProject) : le journal du projet est celui du cloud.
      useAppStore.setState((state) => ({
        projects: state.projects.map((project) => (project.id === result.project.id ? { ...restored, storage: "cloud", cloud } : project)),
      }));
      router.push(`/app/projects/${result.project.id}`);
    } catch {
      toast.error(tr("Téléchargement impossible. Réessayez.", "Download failed. Try again."));
    } finally {
      setOpening(null);
    }
  }

  return (
    <section aria-labelledby="cloud-only-title" className="space-y-3">
      <h2 id="cloud-only-title" className="flex items-center gap-2 text-lg font-semibold">
        <Cloud className="size-4 text-cyan-700 dark:text-cyan-400" aria-hidden />
        {tr("Dans le cloud, pas encore sur cet appareil", "In the cloud, not yet on this device")}
      </h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {remoteOnly.map((item) => (
          <li key={item.projectId}>
            <Card className="flex h-full flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold">{item.name}</h3>
                <Badge tone="cyan">{item.orgName}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {item.dataset?.rowCount != null
                  ? tr(`${formatNumber(item.dataset.rowCount)} lignes`, `${formatNumber(item.dataset.rowCount)} rows`)
                  : tr("Aucune donnée envoyée", "No data uploaded")}{" "}
                · {tr("MAJ", "Updated")} {formatDateTime(item.updatedAt)}
              </p>
              <div className="mt-auto pt-2">
                <Button
                  size="sm"
                  disabled={!item.dataset?.path || opening !== null}
                  tip={tr("Télécharger le projet (données et travail de nettoyage) et l’ouvrir ici", "Download the project (data and cleaning work) and open it here")}
                  onClick={() => void open(item)}
                >
                  <Download className="size-4" aria-hidden />
                  {opening === item.projectId ? tr("Ouverture…", "Opening…") : tr("Ouvrir sur cet appareil", "Open on this device")}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
