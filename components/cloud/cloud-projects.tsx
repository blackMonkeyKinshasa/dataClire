"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cloud, CloudUpload, Download, HardDrive } from "lucide-react";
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
import { formatDateTime } from "@/lib/utils";
import { formatNumber, tr } from "@/lib/i18n";
import type { Project } from "@/types";

/** Contexte cloud partagé par la page (null = pas de compte : tout reste local). */
export function useCloudContext() {
  const [context, setContext] = useState<CloudContext | null>(null);
  useEffect(() => {
    loadCloudContext().then(setContext).catch(() => setContext(null));
  }, []);
  return context;
}

export function StorageBadge({ project }: { project: Project }) {
  return project.storage === "cloud" && project.cloud ? (
    <Badge tone="cyan">
      <Cloud className="mr-1 inline size-3" aria-hidden />
      {tr("Cloud", "Cloud")} · {project.cloud.orgName}
    </Badge>
  ) : (
    <Badge tone="slate">
      <HardDrive className="mr-1 inline size-3" aria-hidden />
      {tr("Cet appareil", "This device")}
    </Badge>
  );
}

/** Bouton « Envoyer dans le cloud » pour un projet resté local. */
export function SendToCloudButton({ project, context }: { project: Project; context: CloudContext | null }) {
  const [pending, setPending] = useState(false);
  const org = context?.orgs.filter(canWriteTo)[0];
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
      tip={tr(`Copier les données brutes dans « ${org.kind === "personal" ? "Espace personnel" : org.name} »`, `Copy the raw data to “${org.name}”`)}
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
  const updateProject = useAppStore((state) => state.updateProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [items, setItems] = useState<CloudProjectSummary[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (!context) return;
    listCloudProjects().then(setItems).catch(() => setItems([]));
  }, [context]);

  if (!context || !items) return null;
  const local = new Set(projects.map((project) => project.cloud?.projectId).filter(Boolean));
  const remoteOnly = items.filter((item) => !local.has(item.projectId));
  if (!remoteOnly.length) return null;

  async function open(item: CloudProjectSummary) {
    if (!item.dataset?.path || !item.dataset.versionId) return;
    setOpening(item.projectId);
    try {
      const file = await downloadRaw(item.dataset.path);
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
      updateProject(result.project.id, (project) => ({
        ...project,
        storage: "cloud",
        cloud: {
          orgId: item.orgId,
          orgName: item.orgName,
          projectId: item.projectId,
          datasetId: item.dataset!.id,
          versionId: item.dataset!.versionId!,
          syncedAt: new Date().toISOString(),
        },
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
                  tip={tr("Télécharger les données brutes et ouvrir le projet ici", "Download the raw data and open the project here")}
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
