"use client";

import { AlertTriangle, CheckCircle2, FolderKanban, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { LinkButton } from "@/components/ui/link-button";
import { EditProjectButton } from "@/components/workbench/project-settings";
import { Badge, Card } from "@/components/ui/card";
import { StoragePanel } from "@/components/workbench/storage-panel";
import { effectiveLimits } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { isEmptyProject, useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";
import type { Project } from "@/types";
import { formatNumber, tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";
import { CloudOnlyProjects, SendToCloudButton, useCloudContext } from "@/components/cloud/cloud-projects";
import { CloudSaveStatus } from "@/components/cloud/save-status";
import type { CloudContext } from "@/lib/cloud/projects";
import { EmptyState } from "@/components/ui/empty-state";

export default function ProjectsPage() {
  const projects = useAppStore((state) => state.projects);
  const subscription = useAppStore((state) => state.subscription);
  const deleteProject = useAppStore((state) => state.deleteProject);
  const [confirmDialog, confirm] = useConfirm();
  const limits = effectiveLimits(subscription.plan);
  const cloud = useCloudContext();

  async function remove(project: Project) {
    const ok = await confirm({
      title: tr(`Supprimer « ${project.name} » ?`, `Delete “${project.name}”?`),
      body: tr(
        project.storage === "cloud"
          ? "Le projet sera supprimé de cet appareil. La copie du cloud reste disponible pour l'organisation."
          : "Le projet et ses données seront supprimés définitivement de cet appareil.",
        project.storage === "cloud"
          ? "The project will be deleted from this device. The cloud copy stays available to the organisation."
          : "The project and its data will be permanently deleted from this device.",
      ),
      confirmLabel: tr("Supprimer définitivement", "Delete permanently"),
      destructive: true,
    });
    if (!ok) return;
    deleteProject(project.id);
    toast.success(tr(`« ${project.name} » supprimé de cet appareil.`, `“${project.name}” deleted from this device.`));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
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
                  `${projects.length} projet(s) sur cet appareil`,
                  `${projects.length} project(s) on this device`,
                )}
          </p>
        </div>
        <LinkButton tip={tr("Créer un projet à partir d'un fichier ou d'un serveur de collecte", "Create a project from a file or a data-collection server")} href="/app/onboarding" variant="accent">
          <Plus className="size-4" />
          {tr("Nouveau projet", "New project")}
        </LinkButton>
      </div>

      {/* Place réservée : le panneau arrive après la mesure du stockage, la liste ne doit pas sauter. */}
      <div className="min-h-[8.625rem] sm:min-h-[5.375rem]">
        <StoragePanel refreshKey={projects.length} />
      </div>

      {projects.length === 0 ? (
        <Card className="px-6">
          <EmptyState
            title={tr("Aucun projet pour l'instant", "No projects yet")}
            description={tr(
              "Importez un CSV ou un classeur Excel, ou connectez KoboToolbox / ODK : le dictionnaire et les contrôles de qualité sont préparés automatiquement.",
              "Import a CSV or an Excel workbook, or connect KoboToolbox / ODK: the dictionary and quality checks are prepared automatically.",
            )}
            action={
              <LinkButton tip={tr("Créer votre premier projet à partir d'un fichier ou d'un serveur de collecte", "Create your first project from a file or a data-collection server")} href="/app/onboarding">
                {tr("Importer un jeu de données", "Import a dataset")}
              </LinkButton>
            }
          />
        </Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id}>
              <ProjectCard project={project} cloud={cloud} onDelete={() => void remove(project)} />
            </li>
          ))}
        </ul>
      )}
      <CloudOnlyProjects context={cloud} />
      {confirmDialog}
    </div>
  );
}

/** Suppression confirmée dans la fenêtre commune (focus sur « Annuler », Échap). */
function ProjectCard({ project, cloud, onDelete }: { project: Project; cloud: CloudContext | null; onDelete: () => void }) {
  const status = useAppStore((state) => state.pipeline[project.id]);
  const open = project.clean.anomalyRows;
  const empty = isEmptyProject(project);
  const computing = !empty && status?.state === "running";

  return (
    <Card className="flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold">
            <FolderKanban className="size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
            <span className="truncate">{project.name}</span>
          </h2>
          {project.description && (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{project.description}</p>
          )}
        </div>
        <Badge tone="indigo">{project.discipline}</Badge>
      </div>
      <CloudSaveStatus project={project} className="mt-2" />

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
        {empty ? (
          <span className="text-muted-foreground">{tr("Aucune donnée importée", "No data imported yet")}</span>
        ) : computing ? (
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

      <div className="mt-auto flex gap-2 pt-4">
        <LinkButton tip={tr("Ouvrir ce projet pour nettoyer les données et rédiger le rapport", "Open this project to clean the data and write the report")} href={`/app/projects/${project.id}`} size="sm">
          {empty ? tr("Importer des données", "Import data") : tr("Ouvrir le workbench", "Open the workbench")}
        </LinkButton>
        <EditProjectButton project={project} size="icon" />
        {empty ? null : <SendToCloudButton project={project} context={cloud} />}
        <Button size="sm" variant="ghost" tip={tr("Supprimer ce projet (une confirmation sera demandée)", "Delete this project (you will be asked to confirm)")} onClick={onDelete} aria-label={tr(`Supprimer ${project.name}`, `Delete ${project.name}`)}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    </Card>
  );
}
