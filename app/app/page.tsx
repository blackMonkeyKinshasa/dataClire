"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FolderKanban, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { EditProjectButton } from "@/components/workbench/project-settings";
import { Badge, Card } from "@/components/ui/card";
import { StoragePanel } from "@/components/workbench/storage-panel";
import { effectiveLimits } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";
import type { Project } from "@/types";
import { formatNumber, tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";

export default function ProjectsPage() {
  const projects = useAppStore((state) => state.projects);
  const subscription = useAppStore((state) => state.subscription);
  const deleteProject = useAppStore((state) => state.deleteProject);
  const [confirming, setConfirming] = useState<string | null>(null);
  const limits = effectiveLimits(subscription.plan);

  function remove(project: Project) {
    deleteProject(project.id);
    setConfirming(null);
    toast.success(tr(`« ${project.name} » supprimé de cet appareil.`, `“${project.name}” deleted from this device.`));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black">
            {tr("Projets de recherche", "Research projects")}
            <FieldHelp
              text={tr(
                "Vos projets, enregistrés dans ce navigateur, sur cet ordinateur.\nUn projet = un fichier de données avec son dictionnaire, ses contrôles et son rapport.\nCliquez sur un projet pour le rouvrir, ou « Nouveau projet » pour importer un autre fichier.",
                "Your projects, saved in this browser, on this computer.\nOne project = one data file with its dictionary, checks and report.\nClick a project to reopen it, or “New project” to import another file.",
              )}
              label={tr("Aide : projets", "Help: projects")}
            />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isSaasEnabled()
              ? tr(
                  `${projects.length} / ${limits.projects} projet(s) · limite ${formatNumber(limits.rows)} lignes · ${limits.languages.join(", ").toUpperCase()}`,
                  `${projects.length} / ${limits.projects} project(s) · limit ${formatNumber(limits.rows)} rows · ${limits.languages.join(", ").toUpperCase()}`,
                )
              : tr(
                  `${projects.length} projet(s) sur cet appareil · scripts ${limits.languages.join(", ").toUpperCase()}`,
                  `${projects.length} project(s) on this device · scripts ${limits.languages.join(", ").toUpperCase()}`,
                )}
          </p>
        </div>
        <LinkButton tip={tr("Créer un projet à partir d'un fichier ou d'un serveur de collecte", "Create a project from a file or a data-collection server")} href="/app/onboarding" variant="accent">
          <Plus className="size-4" />
          {tr("Nouveau projet", "New project")}
        </LinkButton>
      </div>

      <StoragePanel refreshKey={projects.length} />

      {projects.length === 0 ? (
        <Card className="p-8 text-center">
          <FolderKanban className="mx-auto size-6 text-cyan-700 dark:text-cyan-400" aria-hidden />
          <h2 className="mt-3 font-bold">{tr("Aucun projet pour l'instant", "No projects yet")}</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            {tr(
              "Importez un CSV ou un classeur Excel, ou connectez KoboToolbox / ODK : le dictionnaire et les contrôles de qualité sont préparés automatiquement.",
              "Import a CSV or an Excel workbook, or connect KoboToolbox / ODK: the dictionary and quality checks are prepared automatically.",
            )}
          </p>
          <LinkButton tip={tr("Créer votre premier projet à partir d'un fichier ou d'un serveur de collecte", "Create your first project from a file or a data-collection server")} href="/app/onboarding" className="mt-4">
            {tr("Importer un jeu de données", "Import a dataset")}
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
          <dt className="text-muted-foreground">{tr("Observations", "Records")}</dt>
          <dd className="font-mono text-sm font-semibold tabular-nums">
            {formatNumber(project.raw.rowCount)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Variables</dt>
          <dd className="font-mono text-sm font-semibold tabular-nums">{project.codebook.length}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{tr("Règles actives", "Active rules")}</dt>
          <dd className="font-mono text-sm font-semibold tabular-nums">
            {project.rules.filter((rule) => rule.active).length}
          </dd>
        </div>
      </dl>

      <p className="mt-3 flex items-center gap-1.5 text-xs">
        {computing ? (
          <>
            <Loader2 className="size-3.5 animate-spin text-cyan-700 dark:text-cyan-400" aria-hidden />
            <span className="text-muted-foreground">{tr("Nettoyage en cours…", "Cleaning in progress…")}</span>
          </>
        ) : open ? (
          <>
            <AlertTriangle className="size-3.5 text-amber-700 dark:text-amber-400" aria-hidden />
            <span className="text-amber-700 dark:text-amber-400">
              {tr(`${formatNumber(open)} ligne(s) à traiter`, `${formatNumber(open)} row(s) to review`)}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="size-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden />
            <span className="text-emerald-700 dark:text-emerald-400">{tr("Aucune anomalie ouverte", "No open issues")}</span>
          </>
        )}
        <span className="ml-auto text-muted-foreground">{tr("MAJ", "Updated")} {formatDateTime(project.updatedAt)}</span>
      </p>

      <div className="mt-auto pt-4">
        {confirming ? (
          <div
            role="alertdialog"
            aria-label={tr(`Confirmer la suppression de ${project.name}`, `Confirm deletion of ${project.name}`)}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/5 p-3"
          >
            <p className="min-w-40 flex-1 text-xs text-foreground">
              {tr(
                "Supprimer définitivement ce projet et ses données de cet appareil ?",
                "Permanently delete this project and its data from this device?",
              )}
            </p>
            <Button size="sm" variant="destructive" tip={tr("Supprimer définitivement ce projet de cet ordinateur", "Permanently delete this project from this computer")} onClick={onDelete}>
              {tr("Supprimer", "Delete")}
            </Button>
            <Button size="sm" variant="ghost" tip={tr("Garder le projet", "Keep the project")} onClick={onCancelDelete} autoFocus>
              {tr("Annuler", "Cancel")}
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <LinkButton tip={tr("Ouvrir ce projet pour nettoyer les données et rédiger le rapport", "Open this project to clean the data and write the report")} href={`/app/projects/${project.id}`} size="sm">
              {tr("Ouvrir le workbench", "Open the workbench")}
            </LinkButton>
            <EditProjectButton project={project} size="icon" />
            <Button size="sm" variant="ghost" tip={tr("Supprimer ce projet (une confirmation sera demandée)", "Delete this project (you will be asked to confirm)")} onClick={onAskDelete} aria-label={tr(`Supprimer ${project.name}`, `Delete ${project.name}`)}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
