"use client";

import { useMemo, useState } from "react";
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
import { Badge } from "@/components/ui/card";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { useAppStore } from "@/lib/store/app-store";
import { tableBytes } from "@/lib/engine/table";
import { usePipelineStatus } from "@/lib/store/app-store";
import { cn, formatBytes } from "@/lib/utils";
import type { Project, WorkbenchTab } from "@/types";

/** Ordre du parcours : explorer → préparer → analyser → livrer (cf. docs/ARCHITECTURE.md). */
const TABS: Array<{
  id: WorkbenchTab;
  label: string;
  icon: typeof Table;
  help: string;
}> = [
  { id: "eda", label: "Exploration (EDA)", icon: BarChart3, help: HELP.workbench.eda },
  { id: "codebook", label: "Dictionnaire", icon: Database, help: HELP.workbench.codebook },
  { id: "rules", label: "Moteur de règles", icon: SlidersHorizontal, help: HELP.workbench.rules },
  { id: "data", label: "Matrice", icon: Table, help: HELP.workbench.data },
  { id: "report", label: "Rédacteur", icon: FileText, help: HELP.workbench.report },
  { id: "script", label: "Traducteur code", icon: Code2, help: HELP.workbench.script },
  { id: "audit", label: "Audit trail", icon: History, help: HELP.workbench.audit },
  { id: "export", label: "Export", icon: FileCheck2, help: HELP.workbench.export },
  { id: "import", label: "Sources", icon: Upload, help: HELP.workbench.import },
];

export function Workbench({ projectId }: { projectId: string }) {
  const project = useAppStore((state) => state.projects.find((item) => item.id === projectId));
  const updateProject = useAppStore((state) => state.updateProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [tab, setTab] = useState<WorkbenchTab>("eda");
  const [guideHidden, setGuideHidden] = useGuideHidden();
  const raw = project?.raw;
  const rawBytes = useMemo(() => (raw ? tableBytes(raw) : 0), [raw]);

  const tabs = useMemo(
    () =>
      TABS.map((item) =>
        item.id === "data" && project
          ? { ...item, label: `Matrice (${project.clean.table.rowCount})`, help: item.help }
          : item,
      ),
    [project],
  );

  if (!project) {
    return <p className="text-sm text-muted-foreground">Projet introuvable. Retournez au tableau de bord.</p>;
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
            <span>{project.raw.rowCount.toLocaleString("fr-FR")} lignes brutes</span>
            <span title="Mémoire occupée par les données brutes (stockage colonnaire)">
              {formatBytes(rawBytes)} en mémoire
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
              Traitement local
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {guideHidden && (
            <Button type="button" size="sm" variant="outline" onClick={() => setGuideHidden(false)}>
              <Compass className="size-4" />
              Guide
            </Button>
          )}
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

      <nav className="no-print flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-background p-1.5 text-xs">
        {tabs.map((item) => (
          <span key={item.id} className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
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
              label={`Aide onglet ${item.label}`}
              side="bottom"
              className={tab === item.id ? "text-slate-950" : undefined}
            />
          </span>
        ))}
      </nav>

      {tab !== "report" && (
        <div className="no-print">
          <KpiStrip project={project} />
        </div>
      )}

      {tab === "eda" && <EdaPanel project={project} onOpenTab={setTab} />}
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
          <h3 className="text-base font-bold">Sources du projet</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Fichier : {project.dataset.originalFilename || project.dataset.name} · source{" "}
            {project.dataset.source} · {project.raw.rowCount.toLocaleString("fr-FR")} lignes brutes.
          </p>
          <p className="mt-4 text-sm text-muted-foreground">
            Pour travailler sur un autre fichier, ou récupérer directement les réponses d&apos;un
            formulaire KoboToolbox ou ODK Central, créez un nouveau projet et choisissez la source.
          </p>
          <a
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-cyan-500 px-4 text-sm font-bold text-slate-950"
            href="/app/onboarding"
          >
            Importer un autre jeu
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
      title={status?.error}
    >
      {state === "running" && (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Nettoyage en cours…
        </>
      )}
      {state === "idle" && (
        <>
          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
          À jour
          {status?.ms !== undefined && (
            <span className="font-mono tabular-nums">· {(status.ms / 1000).toFixed(2).replace(".", ",")} s</span>
          )}
        </>
      )}
      {state === "error" && (
        <>
          <AlertTriangle className="size-3.5" aria-hidden />
          Calcul impossible — vérifiez la dernière règle
        </>
      )}
    </p>
  );
}
