"use client";

import { useEffect, useMemo } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { workbenchGroups, workbenchTabs } from "@/components/workbench/workbench-tabs";
import { useWorkbenchNav } from "@/lib/store/workbench-nav";
import { AlertTriangle, CheckCircle2, Compass, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { StartGuide, useGuideHidden } from "@/components/workbench/start-guide";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { DEMO_PROJECT_ID, hasCloudAccount } from "@/lib/auth/account";
import { AuditPanel, ExportPanel } from "@/components/workbench/audit-export";
import { ReportBuilder } from "@/components/workbench/report-builder";
import { CodebookPanel } from "@/components/workbench/codebook-panel";
import { DataGrid } from "@/components/workbench/data-grid";
import { EdaPanel } from "@/components/workbench/eda-panel";
import { KpiStrip } from "@/components/workbench/kpi-strip";
import { RulesPanel } from "@/components/workbench/rules-panel";
import { ScriptPanel } from "@/components/workbench/script-panel";
import { SyncCard, useRemoteAutoSync } from "@/components/workbench/sync-card";
import { EditProjectButton } from "@/components/workbench/project-settings";
import { PublishButton } from "@/components/publications/publish-button";
import { CloudSaveStatus } from "@/components/cloud/save-status";
import { researchTypeMeta } from "@/lib/engine/research-types";
import { Badge } from "@/components/ui/card";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { isEmptyProject, useAppStore } from "@/lib/store/app-store";
import { ImportForm } from "@/components/onboarding/import-form";
import { tableBytes } from "@/lib/engine/table";
import { usePipelineStatus } from "@/lib/store/app-store";
import { tipProps } from "@/components/ui/action-tip";
import { cn, formatBytes } from "@/lib/utils";
import type { Project, WorkbenchTab } from "@/types";
import { formatNumber, tr } from "@/lib/i18n";

/** Budget du projet, avec ou sans collecte de terrain (compte requis). */
function BudgetLink({ project }: { project: Project }) {
  const user = useAppStore((state) => state.user);
  if (!hasCloudAccount(user) || project.id === DEMO_PROJECT_ID) return null;
  const link = project.cloud ?? project.budget;
  const query = new URLSearchParams({ tab: "budget", project: link?.projectId ?? `local:${project.id}`, ...(link ? { space: link.orgId } : {}) });
  return (
    <LinkButton href={`/app/organisation?${query}`} size="sm" variant="outline" tip={tr("Prévoir et suivre l'argent de ce projet : postes, dépenses, justificatifs", "Plan and follow this project's money: items, expenses, receipts")}>
      <Wallet className="size-4" aria-hidden />
      {tr("Budget", "Budget")}
    </LinkButton>
  );
}

export function Workbench({ projectId }: { projectId: string }) {
  const project = useAppStore((state) => state.projects.find((item) => item.id === projectId));
  const updateProject = useAppStore((state) => state.updateProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const tab = useWorkbenchNav((state) => state.tab);
  const setTab = useWorkbenchNav((state) => state.setTab);
  const openNav = useWorkbenchNav((state) => state.open);
  const closeNav = useWorkbenchNav((state) => state.close);
  const projectName = project?.name;
  const rowCount = project?.clean.table.rowCount ?? 0;
  const [guideHidden, setGuideHidden] = useGuideHidden();
  const raw = project?.raw;
  const rawBytes = useMemo(() => (raw ? tableBytes(raw) : 0), [raw]);
  useRemoteAutoSync(project);

  const empty = project ? isEmptyProject(project) : false;

  // Le menu latéral affiche les étapes de ce projet tant que la page est ouverte.
  useEffect(() => {
    // Projet vide : pas d'étapes à proposer avant le premier import.
    if (projectName !== undefined && !empty) openNav({ id: projectId, name: projectName, rows: rowCount });
  }, [openNav, projectId, projectName, rowCount, empty]);
  useEffect(() => () => closeNav(projectId), [closeNav, projectId]);

  if (!project) {
    return <p className="text-sm text-muted-foreground">{tr("Projet introuvable. Retournez au tableau de bord.", "Project not found. Go back to the dashboard.")}</p>;
  }

  function save(next: Project) {
    updateProject(projectId, () => next);
  }

  if (empty) {
    return (
      <div className="min-w-0 max-w-full space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{project.name}</h1>
            {project.discipline && <Badge>{project.discipline}</Badge>}
            <Badge tone="indigo">{researchTypeMeta(project.researchType).label}</Badge>
            <EditProjectButton project={project} />
            <BudgetLink project={project} />
          </div>
          {project.description && <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>}
        </div>
        <ImportForm target={project} />
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-6">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{project.name}</h1>
            {project.discipline && <Badge>{project.discipline}</Badge>}
            <Badge tone="indigo">{researchTypeMeta(project.researchType).label}</Badge>
            <EditProjectButton project={project} />
          </div>
          {project.description && (
            <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="font-mono">{project.dataset.originalFilename || project.dataset.name}</span>
            <span>{tr(`${formatNumber(project.raw.rowCount)} lignes brutes`, `${formatNumber(project.raw.rowCount)} raw rows`)}</span>
            <span {...tipProps(tr("Mémoire occupée par les données brutes (stockage colonnaire)", "Memory used by the raw data (column storage)"))}>
              {formatBytes(rawBytes)} {tr("en mémoire", "in memory")}
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
              {tr("Traitement local", "Local processing")}
            </span>
          </p>
          <CloudSaveStatus project={project} detailed className="mt-2" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {guideHidden && (
            <Button type="button" size="sm" variant="outline" tip={tr("Réafficher le guide pas à pas", "Show the step-by-step guide again")} onClick={() => setGuideHidden(false)}>
              <Compass className="size-4" />
              Guide
            </Button>
          )}
          <BudgetLink project={project} />
          <PublishButton project={project} />
          <PipelineIndicator projectId={project.id} />
        </div>
      </div>

      <StartGuide
        project={project}
        tab={tab}
        onOpenTab={setTab}
        hidden={guideHidden}
        onHide={() => setGuideHidden(true)}
      />

      {/* Téléphone : les étapes en liste déroulante (sur ordinateur, elles sont dans le menu latéral). */}
      <div className="no-print lg:hidden">
        <label htmlFor="workbench-step" className="mb-1 block text-xs font-semibold text-muted-foreground">
          {tr("Étape du projet", "Project step")}
        </label>
        <select
          id="workbench-step"
          className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm font-semibold"
          value={tab}
          onChange={(event) => setTab(event.target.value as WorkbenchTab)}
        >
          {workbenchGroups().map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.tabs.map((id) => {
                const item = workbenchTabs().find((entry) => entry.id === id)!;
                return (
                  <option key={id} value={id}>
                    {id === "data" ? `${item.label} (${rowCount})` : item.label}
                  </option>
                );
              })}
            </optgroup>
          ))}
        </select>
      </div>

      {tab !== "report" && (
        <div className="no-print">
          <KpiStrip project={project} />
        </div>
      )}

      {tab === "eda" && <EdaPanel project={project} />}
      {tab === "data" && <DataGrid project={project} onChange={save} />}
      {tab === "codebook" && <CodebookPanel project={project} onChange={save} />}
      {tab === "rules" && <RulesPanel project={project} onChange={save} />}
      {tab === "script" && <ScriptPanel project={project} plan={plan} />}
      {tab === "audit" && <AuditPanel project={project} onChange={save} />}
      {tab === "report" && <ReportBuilder project={project} onChange={save} />}
      {tab === "export" && (
        <ExportPanel project={project} onChange={save} onOpenReport={() => setTab("report")} />
      )}
      {tab === "import" && (
        <div className="animate-fade-in rounded-xl border border-border bg-card p-6">
          <h3 className="flex items-center gap-1 text-base font-semibold">
            {tr("Sources du projet", "Project sources")}
            <FieldHelp text={HELP.panels.sources} label={tr("Aide : sources du projet", "Help: project sources")} />
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            {tr("Fichier", "File")} : {project.dataset.originalFilename || project.dataset.name} · source{" "}
            {project.dataset.source} · {tr(`${formatNumber(project.raw.rowCount)} lignes brutes.`, `${formatNumber(project.raw.rowCount)} raw rows.`)}
          </p>
          <SyncCard project={project} />
          <DismissibleHint id="workbench-new-source" variant="inline" className="mt-4">
            {tr(
              "Pour travailler sur un autre fichier, ou récupérer directement les réponses d'un formulaire KoboToolbox ou ODK Central, créez un nouveau projet et choisissez la source.",
              "To work on another file, or to fetch the responses of a KoboToolbox or ODK Central form directly, create a new project and choose the source.",
            )}
          </DismissibleHint>
          <a
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-cyan-500 px-4 text-sm font-semibold text-slate-950"
            href="/app/onboarding"
          >
            {tr("Importer un autre jeu", "Import another dataset")}
          </a>
        </div>
      )}
    </div>
  );
}

/** État du moteur en arrière-plan, annoncé aux lecteurs d'écran (aria-live). */
function PipelineIndicator({ projectId }: { projectId: string }) {
  const status = usePipelineStatus(projectId);
  const state = status?.state ?? "idle";
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium",
        state === "running" && "border-cyan-500/40 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300",
        state === "idle" && "border-border bg-card text-muted-foreground",
        state === "error" && "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      )}
      {...(status?.error ? tipProps(status.error) : {})}
    >
      {state === "running" && (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          {tr("Nettoyage en cours…", "Cleaning in progress…")}
        </>
      )}
      {state === "idle" && (
        <>
          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
          {tr("À jour", "Up to date")}
          {status?.ms !== undefined && (
            <span className="font-mono tabular-nums">· {formatNumber(status.ms / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s</span>
          )}
        </>
      )}
      {state === "error" && (
        <>
          <AlertTriangle className="size-3.5" aria-hidden />
          {tr("Calcul impossible — vérifiez la dernière règle", "Calculation failed — check the last rule")}
        </>
      )}
    </p>
  );
}
