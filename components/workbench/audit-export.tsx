"use client";

import { useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { ChevronDown, Download, FileCheck2, History, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { downloadDataset, rowsForExport } from "@/lib/engine/dataset-export";
import { qualityReportMarkdown } from "@/lib/engine/report";
import { applyRecommendedTreatments, undoAuditEntry, usePipelineStatus } from "@/lib/store/app-store";
import { changeSetFor, checkUndo } from "@/lib/store/audit-history";
import { describeChangeSet } from "@/lib/store/audit-describe";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { downloadText, uid } from "@/lib/utils";
import type { AuditEntry, Project } from "@/types";
import { countRowsWithMessage } from "@/lib/engine/result";
import { tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { tipProps } from "@/components/ui/action-tip";
import { FieldReportCard } from "@/components/workbench/field-report-card";

/** Entrées montrées au départ ; le reste à la demande. */
const AUDIT_PREVIEW = 10;

export function AuditPanel({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDialog, confirm] = useConfirm();
  const entries = all ? project.auditLog : project.auditLog.slice(0, AUDIT_PREVIEW);
  const hidden = project.auditLog.length - entries.length;

  async function undo(entry: AuditEntry) {
    const changeSet = changeSetFor(project, entry.id);
    const check = checkUndo(project, changeSet);
    if (!check.ok || !changeSet) return;
    const later = project.auditLog.findIndex((item) => item.id === entry.id);
    const ok = await confirm({
      title: tr("Annuler cette modification ?", "Undo this change?"),
      body: (
        <>
          <p>
            {tr(
              `« ${entry.action} » : les éléments listés reprennent leur valeur d'avant. Les ${later} modification(s) faites depuis sont gardées.`,
              `“${entry.action}”: the listed items go back to their previous value. The ${later} change(s) made since are kept.`,
            )}
          </p>
          {check.conflicts.length > 0 && (
            <p className="text-amber-700 dark:text-amber-400">
              {tr(
                "Certains de ces éléments ont été modifiés depuis : ils reprendront quand même leur valeur d'avant cette entrée.",
                "Some of these items were changed since: they will still go back to their value from before this entry.",
              )}
            </p>
          )}
          <p>{tr("L'annulation est notée dans le journal et peut elle-même être annulée.", "The undo is recorded in the log and can itself be undone.")}</p>
        </>
      ),
      confirmLabel: tr("Annuler la modification", "Undo the change"),
    });
    if (!ok) return;
    const next = undoAuditEntry(project, entry.id);
    if (!next) {
      toast.error(tr("Annulation impossible : le projet a changé entre-temps.", "Cannot undo: the project changed in the meantime."));
      return;
    }
    onChange(next);
    setOpenId(next.auditLog[0].id);
    toast.success(tr("Modification annulée.", "Change undone."));
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="space-y-3 p-5">
        <SectionHeader
          divider
          icon={History}
          title={
          <h3 className="flex items-center gap-2 text-base font-semibold">
            {tr("Journal de traçabilité (provenance Open Science)", "Audit log (Open Science provenance)")}
            <FieldHelp text={HELP.panels.audit} label={tr("Aide : journal de traçabilité", "Help: audit log")} />
          </h3>
          }
        >
          <p>
            {tr(
              `Historique des imports, règles, traitements et exports de ce projet · ${project.auditLog.length} entrée(s). Cliquez une entrée pour voir ce qu'elle a modifié et, si besoin, l'annuler.`,
              `History of this project's imports, rules, treatments and exports · ${project.auditLog.length} entr(ies). Click an entry to see what it changed and undo it if needed.`,
            )}
          </p>
        </SectionHeader>
        <ul className="space-y-2">
          {entries.map((entry) => (
            <AuditRow
              key={entry.id}
              project={project}
              entry={entry}
              open={openId === entry.id}
              onToggle={() => setOpenId((current) => (current === entry.id ? null : entry.id))}
              onUndo={() => void undo(entry)}
            />
          ))}
        </ul>
        {project.auditLog.length > AUDIT_PREVIEW && (
          <Button variant="ghost" size="sm" onClick={() => setAll((value) => !value)}>
            <ChevronDown className={`size-4 transition-transform ${all ? "rotate-180" : ""}`} aria-hidden />
            {all
              ? tr("Afficher moins", "Show less")
              : tr(`Afficher les ${hidden} entrées plus anciennes`, `Show the ${hidden} older entries`)}
          </Button>
        )}
      </Card>
      {confirmDialog}
    </div>
  );
}

const KIND_STYLE = {
  added: { sign: "+", className: "text-emerald-700 dark:text-emerald-400" },
  removed: { sign: "−", className: "text-rose-700 dark:text-rose-400" },
  modified: { sign: "~", className: "text-amber-700 dark:text-amber-400" },
} as const;

/** Lignes de détail montrées avant « et N autres ». */
const DETAIL_PREVIEW = 25;

function AuditRow({
  project,
  entry,
  open,
  onToggle,
  onUndo,
}: {
  project: Project;
  entry: AuditEntry;
  open: boolean;
  onToggle: () => void;
  onUndo: () => void;
}) {
  const changeSet = changeSetFor(project, entry.id);
  const undone = changeSet?.undoneBy ? project.auditLog.find((item) => item.id === changeSet.undoneBy) : undefined;
  const detailsId = `audit-${entry.id}`;
  return (
    <li className="rounded-lg border border-border bg-background text-xs">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={onToggle}
        className="flex w-full items-start justify-between gap-3 rounded-lg p-3 text-left hover:bg-muted/60"
      >
        <span className="flex min-w-0 items-start gap-2">
          <ChevronDown className={`mt-0.5 size-3.5 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 font-semibold">
              {entry.action}
              {undone && <Badge tone="slate">{tr("annulée", "undone")}</Badge>}
            </span>
            <span className="block text-[11px] text-muted-foreground">{entry.details}</span>
          </span>
        </span>
        <span className="shrink-0 text-right font-mono text-[10px] text-muted-foreground">
          <span className="block">{entry.timestamp.replace("T", " ").slice(0, 16)}</span>
          <span className="block font-semibold text-cyan-500">{entry.user}</span>
        </span>
      </button>
      {open && <AuditDetails id={detailsId} project={project} entry={entry} undoneAt={undone?.timestamp} onUndo={onUndo} />}
    </li>
  );
}

function AuditDetails({
  id,
  project,
  entry,
  undoneAt,
  onUndo,
}: {
  id: string;
  project: Project;
  entry: AuditEntry;
  undoneAt?: string;
  onUndo: () => void;
}) {
  const [all, setAll] = useState(false);
  const changeSet = changeSetFor(project, entry.id);
  const lines = changeSet ? describeChangeSet(changeSet) : [];
  const check = checkUndo(project, changeSet);
  const shown = all ? lines : lines.slice(0, DETAIL_PREVIEW);
  const reason =
    !check.ok &&
    {
      nothing: changeSet
        ? ""
        : tr(
            "Aucun détail enregistré pour cette entrée : elle ne modifie pas le projet (export, création…) ou elle date d'avant le suivi détaillé.",
            "No details recorded for this entry: it does not change the project (export, creation…) or it predates detailed tracking.",
          ),
      undone: tr(`Déjà annulée le ${undoneAt?.replace("T", " ").slice(0, 16) ?? ""}.`, `Already undone on ${undoneAt?.replace("T", " ").slice(0, 16) ?? ""}.`),
      raw_lost: tr(
        "Cette modification touche les lignes ou colonnes des données : elle ne s'annule que pendant la session où elle a été faite (avant rechargement de la page).",
        "This change affects data rows or columns: it can only be undone during the session it was made in (before reloading the page).",
      ),
      raw_changed: tr(
        "Les lignes ou colonnes des données ont changé depuis : annulez d'abord les modifications plus récentes des données.",
        "Data rows or columns changed since: undo the more recent data changes first.",
      ),
    }[check.reason];
  return (
    <div id={id} className="space-y-2 border-t border-border px-3 pb-3 pt-2" data-testid="audit-details">
      {lines.length > 0 ? (
        <ul className="space-y-1">
          {shown.map((line, index) => (
            <li key={index} className="flex gap-2">
              <span className={`w-3 shrink-0 text-center font-mono font-semibold ${KIND_STYLE[line.kind].className}`} aria-hidden>
                {KIND_STYLE[line.kind].sign}
              </span>
              <span className="min-w-0">
                <span className="text-muted-foreground">
                  {line.kind === "added" ? tr("Ajout · ", "Added · ") : line.kind === "removed" ? tr("Retrait · ", "Removed · ") : ""}
                  {line.group}
                  {" : "}
                </span>
                <span className="font-semibold break-words">{line.label}</span>
                {line.details && line.details.length > 0 && (
                  <span className="block font-mono text-[11px] text-muted-foreground">{line.details.join(" · ")}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {lines.length > DETAIL_PREVIEW && (
        <Button variant="ghost" size="sm" onClick={() => setAll((value) => !value)}>
          {all ? tr("Afficher moins", "Show less") : tr(`et ${lines.length - DETAIL_PREVIEW} autre(s)…`, `and ${lines.length - DETAIL_PREVIEW} more…`)}
        </Button>
      )}
      {reason && <p className="text-muted-foreground">{reason}</p>}
      {check.ok && (
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onUndo}
            tip={tr("Remettre les éléments ci-dessus comme avant cette modification", "Put the items above back as they were before this change")}
          >
            <Undo2 className="size-4" />
            {tr("Annuler cette modification", "Undo this change")}
          </Button>
        </div>
      )}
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
        <SectionHeader divider icon={FileCheck2} title={
        <h3 className="flex items-center gap-2 text-base font-semibold">
          {tr("Qualité avant extraction", "Quality before extraction")}
          <FieldHelp text={HELP.panels.exportQuality} label={tr("Aide : qualité avant extraction", "Help: quality before extraction")} />
        </h3>
        } />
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
        <SectionHeader divider icon={Download} title={
          <h3 className="flex items-center gap-2 text-base font-semibold">
            {tr("Extraire le fichier nettoyé", "Extract the cleaned file")}
            <FieldHelp text={HELP.panels.exportFile} label={tr("Aide : extraire le fichier nettoyé", "Help: extract the cleaned file")} />
          </h3>
        } actions={
          <Badge tone={remaining ? "amber" : "emerald"}>
            {remaining ? tr("Traitement conseillé", "Treatment advised") : tr("Prêt", "Ready")}
          </Badge>
        } />
        <DismissibleHint id="export-codebook-only" variant="inline">
          {tr("Le CSV/Excel exporté ne contient que les variables du codebook (sans colonnes internes). Les sentinelles déjà recodées apparaissent en cellules vides (NA).", "The exported CSV/Excel only holds the codebook variables (no internal columns). Sentinel codes already recoded appear as empty cells (NA).")}
        </DismissibleHint>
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
            <span className="block font-semibold">{tr(`CSV traité (${treatedCount} lignes)`, `Treated CSV (${treatedCount} rows)`)}</span>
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
            <span className="block font-semibold">{tr("Excel traité (.xlsx)", "Treated Excel (.xlsx)")}</span>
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
            <span className="block font-semibold">{tr(`CSV conforme (${compliantCount} lignes)`, `Compliant CSV (${compliantCount} rows)`)}</span>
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
