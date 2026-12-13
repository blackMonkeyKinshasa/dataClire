"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Code2,
  Database,
  FileCheck2,
  FileText,
  History,
  SlidersHorizontal,
  Table,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Upload,
  Compass,
  LifeBuoy,
} from "lucide-react";
import { StartGuide, useGuideHidden } from "@/components/workbench/start-guide";
import { Button } from "@/components/ui/button";
import { AuditPanel, ExportPanel } from "@/components/workbench/audit-export";
import { ReportBuilder } from "@/components/workbench/report-builder";
import { CodebookPanel } from "@/components/workbench/codebook-panel";
import { DataGrid } from "@/components/workbench/data-grid";
import { EdaPanel } from "@/components/workbench/eda-panel";
import { KpiStrip } from "@/components/workbench/kpi-strip";
import { RulesPanel } from "@/components/workbench/rules-panel";
import { ScriptPanel } from "@/components/workbench/script-panel";
import { SyncCard, useRemoteAutoSync } from "@/components/workbench/sync-card";
import { Badge } from "@/components/ui/card";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { useAppStore } from "@/lib/store/app-store";
import { tableBytes } from "@/lib/engine/table";
import { usePipelineStatus } from "@/lib/store/app-store";
import { tipProps } from "@/components/ui/action-tip";
import { cn, formatBytes } from "@/lib/utils";
import type { Project, WorkbenchTab } from "@/types";
import { formatNumber, tr } from "@/lib/i18n";

/** Ordre du parcours : explorer → préparer → analyser → livrer (cf. docs/ARCHITECTURE.md). */
function workbenchTabs(): Array<{
  id: WorkbenchTab;
  label: string;
  icon: typeof Table;
  help: string;
  tip: string;
}> {
  return [
    { id: "eda", label: tr("Exploration (EDA)", "Exploration (EDA)"), icon: BarChart3, help: HELP.workbench.eda, tip: tr("Voir un aperçu de chaque variable : valeurs manquantes, répartitions, graphiques", "See an overview of each variable: missing values, distributions, charts") },
    { id: "codebook", label: tr("Dictionnaire", "Dictionary"), icon: Database, help: HELP.workbench.codebook, tip: tr("Décrire et renommer les variables (type, unité, libellé)", "Describe and rename the variables (type, unit, label)") },
    { id: "rules", label: tr("Moteur de règles", "Rules engine"), icon: SlidersHorizontal, help: HELP.workbench.rules, tip: tr("Choisir les contrôles de qualité et de cohérence appliqués aux données", "Choose the quality and consistency checks applied to the data") },
    { id: "data", label: tr("Matrice", "Data grid"), icon: Table, help: HELP.workbench.data, tip: tr("Parcourir le tableau et corriger les anomalies une à une", "Browse the table and fix issues one by one") },
    { id: "report", label: tr("Rédacteur", "Report writer"), icon: FileText, help: HELP.workbench.report, tip: tr("Composer le rapport final et l'exporter (Word, PowerPoint, Excel, PDF)", "Build the final report and export it (Word, PowerPoint, Excel, PDF)") },
    { id: "script", label: tr("Traducteur code", "Code translator"), icon: Code2, help: HELP.workbench.script, tip: tr("Obtenir le même nettoyage en code R, Python, Stata ou SPSS", "Get the same cleaning as R, Python, Stata or SPSS code") },
    { id: "audit", label: tr("Audit trail", "Audit trail"), icon: History, help: HELP.workbench.audit, tip: tr("Voir l'historique de chaque modification faite aux données", "See the history of every change made to the data") },
    { id: "export", label: tr("Export", "Export"), icon: FileCheck2, help: HELP.workbench.export, tip: tr("Télécharger le fichier nettoyé et le rapport d'audit", "Download the cleaned file and the audit report") },
    { id: "import", label: tr("Sources", "Sources"), icon: Upload, help: HELP.workbench.import, tip: tr("Changer ou recharger la source de données", "Change or reload the data source") },
  ];
}

export function Workbench({ projectId }: { projectId: string }) {
  const project = useAppStore((state) => state.projects.find((item) => item.id === projectId));
  const updateProject = useAppStore((state) => state.updateProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [tab, setTab] = useState<WorkbenchTab>("eda");
  const [guideHidden, setGuideHidden] = useGuideHidden();
  const raw = project?.raw;
  const rawBytes = useMemo(() => (raw ? tableBytes(raw) : 0), [raw]);
  useRemoteAutoSync(project);

  const tabs = useMemo(
    () =>
      workbenchTabs().map((item) =>
        item.id === "data" && project
          ? { ...item, label: `${item.label} (${project.clean.table.rowCount})`, help: item.help }
          : item,
      ),
    [project],
  );

  if (!project) {
    return <p className="text-sm text-muted-foreground">{tr("Projet introuvable. Retournez au tableau de bord.", "Project not found. Go back to the dashboard.")}</p>;
  }

  function save(next: Project) {
    updateProject(projectId, () => next);
  }

  return (
    <div className="min-w-0 max-w-full space-y-6">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black">{project.name}</h1>
            <Badge>{project.discipline}</Badge>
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
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {guideHidden && (
            <Button type="button" size="sm" variant="outline" tip={tr("Réafficher le guide pas à pas", "Show the step-by-step guide again")} onClick={() => setGuideHidden(false)}>
              <Compass className="size-4" />
              Guide
            </Button>
          )}
          <Link
            href="/app/faq"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted"
            {...tipProps(tr("Toutes les options expliquées : « Comment faire… »", "Every option explained: “How do I…”"))}
          >
            <LifeBuoy className="size-4" />
            FAQ
          </Link>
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

      {/* Toujours visible en faisant défiler : collée sous l'en-tête (h-16), sur une bande opaque. */}
      <div className="no-print sticky top-16 z-10 -mx-4 bg-background px-4 py-2 sm:-mx-6 sm:px-6">
      <nav
        aria-label={tr("Onglets du projet", "Project tabs")}
        className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-background p-1.5 text-xs"
      >
        {tabs.map((item) => (
          <span key={item.id} className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              {...tipProps(item.tip)}
              onClick={() => setTab(item.id)}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium",
                tab === item.id
                  ? "bg-cyan-500 font-bold text-slate-950 shadow-md"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <item.icon className="size-4" />
              {item.label}
            </button>
            <FieldHelp
              text={item.help}
              label={tr(`Aide onglet ${item.label}`, `${item.label} tab help`)}
              side="bottom"
              className={tab === item.id ? "text-slate-950" : undefined}
            />
          </span>
        ))}
      </nav>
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
      {tab === "audit" && <AuditPanel project={project} />}
      {tab === "report" && <ReportBuilder project={project} onChange={save} />}
      {tab === "export" && (
        <ExportPanel project={project} onChange={save} onOpenReport={() => setTab("report")} />
      )}
      {tab === "import" && (
        <div className="animate-fade-in rounded-2xl border border-border bg-card p-6">
          <h3 className="flex items-center gap-1 text-base font-bold">
            {tr("Sources du projet", "Project sources")}
            <FieldHelp text={HELP.panels.sources} label={tr("Aide : sources du projet", "Help: project sources")} />
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            {tr("Fichier", "File")} : {project.dataset.originalFilename || project.dataset.name} · source{" "}
            {project.dataset.source} · {tr(`${formatNumber(project.raw.rowCount)} lignes brutes.`, `${formatNumber(project.raw.rowCount)} raw rows.`)}
          </p>
          <SyncCard project={project} />
          <p className="mt-4 text-sm text-muted-foreground">
            {tr(
              "Pour travailler sur un autre fichier, ou récupérer directement les réponses d'un formulaire KoboToolbox ou ODK Central, créez un nouveau projet et choisissez la source.",
              "To work on another file, or to fetch the responses of a KoboToolbox or ODK Central form directly, create a new project and choose the source.",
            )}
          </p>
          <a
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-cyan-500 px-4 text-sm font-bold text-slate-950"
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
