"use client";

import { useState } from "react";
import { ChevronDown, Download, FileCheck2, History } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { downloadDataset, rowsForExport } from "@/lib/engine/dataset-export";
import { qualityReportMarkdown } from "@/lib/engine/report";
import { applyRecommendedTreatments, usePipelineStatus } from "@/lib/store/app-store";
import { downloadText, uid } from "@/lib/utils";
import type { Project } from "@/types";
import { countRowsWithMessage } from "@/lib/engine/result";
import { tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { tipProps } from "@/components/ui/action-tip";
import { FieldReportCard } from "@/components/workbench/field-report-card";

/** Entrées montrées au départ ; le reste à la demande. */
const AUDIT_PREVIEW = 10;

export function AuditPanel({ project }: { project: Project }) {
  const [all, setAll] = useState(false);
  const entries = all ? project.auditLog : project.auditLog.slice(0, AUDIT_PREVIEW);
  const hidden = project.auditLog.length - entries.length;
  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="space-y-3 p-5">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold">
            <History className="size-5 text-cyan-500" />
            {tr("Journal de traçabilité (provenance Open Science)", "Audit log (Open Science provenance)")}
            <FieldHelp text={HELP.panels.audit} label={tr("Aide : journal de traçabilité", "Help: audit log")} />
          </h3>
          <p className="text-xs text-muted-foreground">
            {tr(
              `Historique immuable des imports, règles, traitements et exports de ce projet · ${project.auditLog.length} entrée(s).`,
              `Unchangeable history of this project's imports, rules, treatments and exports · ${project.auditLog.length} entr(ies).`,
            )}
          </p>
        </div>
        {entries.map((entry) => (
          <div
            key={entry.id}
            className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background p-3 text-xs"
          >
            <div className="min-w-0">
              <p className="font-bold">{entry.action}</p>
              <p className="text-[11px] text-muted-foreground">{entry.details}</p>
            </div>
            <div className="shrink-0 text-right font-mono text-[10px] text-muted-foreground">
              <div>{entry.timestamp.replace("T", " ").slice(0, 16)}</div>
              <div className="font-semibold text-cyan-500">{entry.user}</div>
            </div>
          </div>
        ))}
        {project.auditLog.length > AUDIT_PREVIEW && (
          <Button variant="ghost" size="sm" onClick={() => setAll((value) => !value)}>
            <ChevronDown className={`size-4 transition-transform ${all ? "rotate-180" : ""}`} aria-hidden />
            {all
              ? tr("Afficher moins", "Show less")
              : tr(`Afficher les ${hidden} entrées plus anciennes`, `Show the ${hidden} older entries`)}
          </Button>
        )}
      </Card>
    </div>
  );
}

export function ExportPanel({
  project,
  onChange,
  onOpenReport,
}: {
  project: Project;
  onChange: (project: Project) => void;
  onOpenReport?: () => void;
}) {
  const computing = usePipelineStatus(project.id)?.state === "running";
  const remaining = project.clean.anomalyRows;
  const treatedCount = rowsForExport(project, "treated").length;
  const compliantCount = rowsForExport(project, "compliant").length;
  const ethics = countRowsWithMessage(project.clean.anomalies, (item) => item.toLowerCase().includes("consent"));

  function track(format: string, filename: string, rows: number) {
    onChange({
      ...project,
      exportHistory: [
        {
          id: uid("exp"),
          format,
          filename,
          rows,
          createdAt: new Date().toISOString(),
        },
        ...project.exportHistory,
      ],
      auditLog: [
        {
          id: uid("log"),
          timestamp: new Date().toISOString(),
          user: "Research_User",
          action: `Export ${format}`,
          details: tr(`${filename} · ${rows} lignes`, `${filename} · ${rows} rows`),
        },
        ...project.auditLog,
      ],
    });
  }

  function exportFile(mode: "treated" | "compliant", format: "csv" | "xlsx") {
    const result = downloadDataset(project, mode, format);
    track(format, result.filename, result.rows);
    toast.success(tr(`${result.filename} prêt (${result.rows} lignes).`, `${result.filename} ready (${result.rows} rows).`));
  }

  return (
    <div className="grid gap-6 md:grid-cols-2 animate-fade-in">
      <Card className="space-y-4 p-6">
        <h3 className="flex items-center gap-2 text-base font-bold">
          <FileCheck2 className="size-5 text-emerald-500" />
          {tr("Qualité avant extraction", "Quality before extraction")}
          <FieldHelp text={HELP.panels.exportQuality} label={tr("Aide : qualité avant extraction", "Help: quality before extraction")} />
        </h3>
        <div className="space-y-2 rounded-xl border border-border bg-background p-4 text-xs">
          <Row label={tr("Lignes après pipeline", "Rows after the pipeline")} value={String(treatedCount)} tone="text-cyan-500" />
          <Row label={tr("Lignes sans anomalie restante", "Rows with no remaining issue")} value={String(compliantCount)} tone="text-emerald-500" />
          <Row
            label={tr("Incohérences encore ouvertes", "Inconsistencies still open")}
            value={tr(`${remaining} cas`, `${remaining} case(s)`)}
            tone={remaining ? "text-amber-500" : "text-emerald-500"}
          />
          <Row label={tr("Incohérences éthiques ouvertes", "Open ethics issues")} value={tr(`${ethics} cas`, `${ethics} case(s)`)} tone="text-rose-400" />
        </div>
        {remaining > 0 && (
          <Button
            className="w-full"
            tip={tr("Appliquer toutes les corrections recommandées avant de télécharger le fichier", "Apply every recommended fix before downloading the file")} onClick={() => {
              onChange(applyRecommendedTreatments(project));
              toast.success(tr("Incohérences traitées. Vous pouvez extraire le fichier propre.", "Inconsistencies treated. You can extract the clean file."));
            }}
          >
            {tr("Traiter puis préparer l'export", "Treat, then prepare the export")}
          </Button>
        )}
        {onOpenReport && (
          <Button className="w-full" tip={tr("Aller à l'onglet Rédacteur pour composer le rapport final", "Go to the Report writer tab to build the final report")} onClick={onOpenReport}>
            {tr("Ouvrir le rédacteur de rapport", "Open the report writer")}
          </Button>
        )}
        <Button
          variant="outline"
          className="w-full"
          disabled={computing}
          tip={tr("Télécharger un compte rendu de la qualité des données et des corrections faites", "Download a summary of the data quality and of the fixes made")} onClick={() => {
            const markdown = qualityReportMarkdown(project);
            downloadText(`${project.dataset.name}_quality_report.md`, markdown, "text/markdown");
            track("markdown", `${project.dataset.name}_quality_report.md`, project.clean.table.rowCount);
            toast.success(tr("Rapport Markdown généré.", "Markdown report generated."));
          }}
        >
          {tr("Télécharger le rapport d'audit (.md)", "Download the audit report (.md)")}
        </Button>
      </Card>
      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold">
            <Download className="size-5 text-cyan-500" />
            {tr("Extraire le fichier nettoyé", "Extract the cleaned file")}
            <FieldHelp text={HELP.panels.exportFile} label={tr("Aide : extraire le fichier nettoyé", "Help: extract the cleaned file")} />
          </h3>
          <Badge tone={remaining ? "amber" : "emerald"}>
            {remaining ? tr("Traitement conseillé", "Treatment advised") : tr("Prêt", "Ready")}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          {tr("Le CSV/Excel exporté ne contient que les variables du codebook (sans colonnes internes). Les sentinelles déjà recodées apparaissent en cellules vides (NA).", "The exported CSV/Excel only holds the codebook variables (no internal columns). Sentinel codes already recoded appear as empty cells (NA).")}
        </p>
        {computing && (
          <p role="status" className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
            {tr("Nettoyage en cours de recalcul… les exports se débloquent dès qu'il est terminé.", "Cleaning is being recalculated… exports unlock as soon as it is done.")}
          </p>
        )}
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-background p-3 text-left text-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          disabled={computing}
          {...tipProps(tr("Télécharger toutes les lignes corrigées au format CSV", "Download every corrected row as CSV"))} onClick={() => exportFile("treated", "csv")}
        >
          <span>
            <span className="block font-bold">{tr(`CSV traité (${treatedCount} lignes)`, `Treated CSV (${treatedCount} rows)`)}</span>
            <span className="text-muted-foreground">{tr("Valeurs corrigées, y compris lignes encore flaguées", "Corrected values, including rows still flagged")}</span>
          </span>
          <Download className="size-4 text-cyan-500" />
        </button>
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-background p-3 text-left text-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          disabled={computing}
          {...tipProps(tr("Télécharger toutes les lignes corrigées au format Excel", "Download every corrected row as Excel"))} onClick={() => exportFile("treated", "xlsx")}
        >
          <span>
            <span className="block font-bold">{tr("Excel traité (.xlsx)", "Treated Excel (.xlsx)")}</span>
            <span className="text-muted-foreground">{tr("Même contenu, ouverture directe dans Excel", "Same content, opens directly in Excel")}</span>
          </span>
          <Download className="size-4 text-cyan-500" />
        </button>
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-left text-xs hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={computing}
          {...tipProps(tr("Télécharger seulement les lignes sans aucune anomalie restante", "Download only the rows with no remaining issue"))} onClick={() => exportFile("compliant", "csv")}
        >
          <span>
            <span className="block font-bold">{tr(`CSV conforme (${compliantCount} lignes)`, `Compliant CSV (${compliantCount} rows)`)}</span>
            <span className="text-muted-foreground">{tr("Uniquement les lignes sans anomalie restante", "Only rows with no remaining issue")}</span>
          </span>
          <Download className="size-4 text-cyan-500" />
        </button>
      </Card>
      <FieldReportCard project={project} onExported={(format, filename, rows) => track(tr(`terrain ${format}`, `field ${format}`), filename, rows)} />
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{label}</span>
      <strong className={`font-mono ${tone}`}>{value}</strong>
    </div>
  );
}
