"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FolderKanban, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { Badge, Card } from "@/components/ui/card";
import { StoragePanel } from "@/components/workbench/storage-panel";
import { effectiveLimits } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";
import type { Project } from "@/types";

export default function ProjectsPage() {
  const projects = useAppStore((state) => state.projects);
  const subscription = useAppStore((state) => state.subscription);
  const deleteProject = useAppStore((state) => state.deleteProject);
  const [confirming, setConfirming] = useState<string | null>(null);
  const limits = effectiveLimits(subscription.plan);

  function remove(project: Project) {
    deleteProject(project.id);
    setConfirming(null);
    toast.success(`« ${project.name} » supprimé de cet appareil.`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">Projets de recherche</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isSaasEnabled()
              ? `${projects.length} / ${limits.projects} projet(s) · limite ${limits.rows.toLocaleString("fr-FR")} lignes · ${limits.languages.join(", ").toUpperCase()}`
              : `${projects.length} projet(s) sur cet appareil · scripts ${limits.languages.join(", ").toUpperCase()}`}
          </p>
        </div>
        <LinkButton href="/app/onboarding" variant="accent">
          <Plus className="size-4" />
          Nouveau projet
        </LinkButton>
      </div>

      <StoragePanel refreshKey={projects.length} />

      {projects.length === 0 ? (
        <Card className="p-8 text-center">
          <FolderKanban className="mx-auto size-6 text-cyan-700 dark:text-cyan-400" aria-hidden />
          <h2 className="mt-3 font-bold">Aucun projet pour l&apos;instant</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            Importez un CSV ou un classeur Excel : le dictionnaire et les contrôles de qualité sont
            préparés automatiquement.
          </p>
          <LinkButton href="/app/onboarding" className="mt-4">
            Importer un jeu de données
          </LinkButton>
        </Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id}>
              <ProjectCard
                project={project}
                confirming={confirming === project.id}
                onAskDelete={() => setConfirming(project.id)}
                onCancelDelete={() => setConfirming(null)}
                onDelete={() => remove(project)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProjectCard({
  project,
  confirming,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  project: Project;
  confirming: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const status = useAppStore((state) => state.pipeline[project.id]);
  const open = project.clean.anomalyRows;
  const computing = status?.state === "running";

  return (
    <Card className="flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-bold">
            <FolderKanban className="size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
            <span className="truncate">{project.name}</span>
          </h2>
          {project.description && (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{project.description}</p>
          )}
        </div>
        <Badge tone="indigo">{project.discipline}</Badge>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground">Observations</dt>
          <dd className="font-mono text-sm font-semibold tabular-nums">
            {project.raw.rowCount.toLocaleString("fr-FR")}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Variables</dt>
          <dd className="font-mono text-sm font-semibold tabular-nums">{project.codebook.length}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Règles actives</dt>
          <dd className="font-mono text-sm font-semibold tabular-nums">
            {project.rules.filter((rule) => rule.active).length}
          </dd>
        </div>
      </dl>

      <p className="mt-3 flex items-center gap-1.5 text-xs">
        {computing ? (
          <>
            <Loader2 className="size-3.5 animate-spin text-cyan-700 dark:text-cyan-400" aria-hidden />
            <span className="text-muted-foreground">Nettoyage en cours…</span>
          </>
        ) : open ? (
          <>
            <AlertTriangle className="size-3.5 text-amber-700 dark:text-amber-400" aria-hidden />
            <span className="text-amber-700 dark:text-amber-400">
              {open.toLocaleString("fr-FR")} ligne(s) à traiter
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="size-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden />
            <span className="text-emerald-700 dark:text-emerald-400">Aucune anomalie ouverte</span>
          </>
        )}
        <span className="ml-auto text-muted-foreground">MAJ {formatDateTime(project.updatedAt)}</span>
      </p>

      <div className="mt-auto pt-4">
        {confirming ? (
          <div
            role="alertdialog"
            aria-label={`Confirmer la suppression de ${project.name}`}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/5 p-3"
          >
            <p className="min-w-40 flex-1 text-xs text-foreground">
              Supprimer définitivement ce projet et ses données de cet appareil ?
            </p>
            <Button size="sm" variant="destructive" onClick={onDelete}>
              Supprimer
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancelDelete} autoFocus>
              Annuler
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <LinkButton href={`/app/projects/${project.id}`} size="sm">
              Ouvrir le workbench
            </LinkButton>
            <Button size="sm" variant="ghost" onClick={onAskDelete} aria-label={`Supprimer ${project.name}`}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
