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
  Upload,
} from "lucide-react";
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
import { cn } from "@/lib/utils";
import type { Project, WorkbenchTab } from "@/types";

const TABS: Array<{
  id: WorkbenchTab;
  label: string;
  icon: typeof Table;
  help: string;
}> = [
  { id: "eda", label: "Exploration (EDA)", icon: BarChart3, help: HELP.workbench.eda },
  { id: "data", label: "Matrice", icon: Table, help: HELP.workbench.data },
  { id: "codebook", label: "Dictionnaire", icon: Database, help: HELP.workbench.codebook },
  { id: "rules", label: "Moteur de règles", icon: SlidersHorizontal, help: HELP.workbench.rules },
  { id: "script", label: "Traducteur code", icon: Code2, help: HELP.workbench.script },
  { id: "audit", label: "Audit trail", icon: History, help: HELP.workbench.audit },
  { id: "report", label: "Rédacteur", icon: FileText, help: HELP.workbench.report },
  { id: "export", label: "Export", icon: FileCheck2, help: HELP.workbench.export },
  { id: "import", label: "Sources", icon: Upload, help: HELP.workbench.import },
];

export function Workbench({ projectId }: { projectId: string }) {
  const project = useAppStore((state) => state.projects.find((item) => item.id === projectId));
  const updateProject = useAppStore((state) => state.updateProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [tab, setTab] = useState<WorkbenchTab>("eda");

  const tabs = useMemo(
    () =>
      TABS.map((item) =>
        item.id === "data" && project
          ? { ...item, label: `Matrice (${project.rows.length})`, help: item.help }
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
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black">{project.name}</h1>
            <Badge>{project.discipline}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>
        </div>
      </div>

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
            {project.dataset.source} · {project.rawRows.length} lignes brutes.
          </p>
          <p className="mt-4 text-sm text-muted-foreground">
            Pour un nouveau fichier, créez un projet depuis l&apos;onboarding. Les connecteurs
            Kobo / ODK / REDCap utilisent les mêmes parseurs une fois le token API renseigné.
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
