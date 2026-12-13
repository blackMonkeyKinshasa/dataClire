"use client";

import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  BarChart3,
  Eye,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Lightbulb,
  Loader2,
  Plus,
  Presentation,
  Printer,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ReportBlockView } from "@/components/workbench/report-charts";
import { KpiPicker } from "@/components/workbench/kpi-picker";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Textarea } from "@/components/ui/input";
import { HELP, REPORT_BLOCK_HELP } from "@/lib/help/copy";
import {
  defaultReport,
  draftNarrative,
  ensureReport,
  newBlock,
  newCondensedGroup,
} from "@/lib/engine/report-doc";
import {
  buildReportModel,
  capturePreviewImages,
  reportDocx,
  reportPptx,
  reportXlsx,
} from "@/lib/engine/report-export";
import { usePipelineStatus } from "@/lib/store/app-store";
import { printReportHtml, reportPrintHtml } from "@/lib/engine/report-print";
import { cn, downloadBlob, downloadText, nowIso, uid } from "@/lib/utils";
import { projectForExport } from "@/lib/engine/dataset-export";
import type { Project, ReportBlock, ReportBlockKind, ReportCondensedGroup, ReportDocument } from "@/types";
import { tr } from "@/lib/i18n";
import { tipProps } from "@/components/ui/action-tip";
import { TruncatedText } from "@/components/ui/truncated-text";
import { CollapseToggle, usePersistentOpen } from "@/components/ui/collapsible";

function palette(): Array<{ kind: ReportBlockKind; label: string; hint: string }> {
  return [
    { kind: "heading", label: tr("Titre", "Heading"), hint: tr("Titre de section", "Section heading") },
    { kind: "text", label: tr("Paragraphe", "Paragraph"), hint: tr("Texte libre, rédigeable", "Free text you can write") },
    { kind: "kpis", label: tr("Indicateurs", "Indicators"), hint: tr("Chiffres clés au choix", "Key figures of your choice") },
    { kind: "completeness", label: tr("Complétude", "Completeness"), hint: tr("Barres / groupes", "Bars / groups") },
    { kind: "histogram", label: tr("Histogramme", "Histogram"), hint: tr("Distribution numérique", "Numeric distribution") },
    { kind: "frequencies", label: tr("Fréquences", "Frequencies"), hint: tr("Camembert en barres", "Pie chart as bars") },
    { kind: "crosstab", label: tr("Tableau croisé", "Cross table"), hint: tr("Deux facteurs", "Two factors") },
    { kind: "codebook", label: tr("Dictionnaire", "Dictionary"), hint: tr("Variables ou groupes", "Variables or groups") },
    { kind: "rules", label: tr("Pipeline", "Pipeline"), hint: tr("Règles appliquées", "Applied rules") },
  ];
}

export function ReportBuilder({
  project: fullProject,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  // Le rapport ne voit que les colonnes cochées « Dans l'export » du dictionnaire ;
  // les enregistrements repartent toujours du projet complet.
  const project = useMemo(() => projectForExport(fullProject), [fullProject]);
  // On édite le rapport complet (rien n'est perdu quand on décoche une colonne) ;
  // on affiche les blocs vus à travers les colonnes gardées.
  const report = ensureReport(fullProject);
  const shownBlocks = new Map(ensureReport(project).blocks.map((block) => [block.id, block]));
  /** Exports bloqués tant que le nettoyage tourne : pas de rapport sur un état périmé. */
  const computing = usePipelineStatus(project.id)?.state === "running";
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [editingGroups, setEditingGroups] = useState(false);
  const [editingKpis, setEditingKpis] = useState<string | null>(null);
  const [writerOpen, setWriterOpen] = usePersistentOpen("report-writer", false);
  const [variableFilter, setVariableFilter] = useState("");

  useEffect(() => {
    if (!project.report) {
      onChange({ ...fullProject, report: defaultReport(project), updatedAt: nowIso() });
    }
  }, [project.id, project.report, project, fullProject, onChange]);

  function save(next: ReportDocument) {
    onChange({ ...fullProject, report: next, updatedAt: nowIso() });
  }

  function insert(kind: ReportBlockKind, at = report.blocks.length) {
    const blocks = [...report.blocks];
    blocks.splice(at, 0, newBlock(kind, project));
    save({ ...report, blocks });
    toast.success(tr("Bloc ajouté au rapport.", "Block added to the report."));
  }

  function updateBlock(id: string, patch: Partial<ReportBlock>) {
    save({
      ...report,
      blocks: report.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)),
    });
  }

  /** Lecture automatique → paragraphe modifiable juste après le graphique. */
  function editInsights(id: string, lines: string[]) {
    const at = report.blocks.findIndex((block) => block.id === id);
    if (at < 0) return;
    const text = { ...newBlock("text", project), title: tr("Interprétation", "Interpretation"), body: lines.join(" ") };
    const blocks = report.blocks.map((block) => (block.id === id ? { ...block, insights: false } : block));
    blocks.splice(at + 1, 0, text);
    save({ ...report, blocks });
    toast.success(tr("Texte copié dans un paragraphe modifiable.", "Text copied into an editable paragraph."));
  }

  function removeBlock(id: string) {
    save({ ...report, blocks: report.blocks.filter((block) => block.id !== id) });
  }

  function moveBlock(from: number, to: number) {
    if (from === to || to < 0 || to > report.blocks.length) return;
    const blocks = [...report.blocks];
    const [item] = blocks.splice(from, 1);
    blocks.splice(to > from ? to - 1 : to, 0, item);
    save({ ...report, blocks });
  }

  function saveGroups(groups: ReportCondensedGroup[]) {
    save({ ...report, groups });
  }

  function inviteCondense() {
    setEditingGroups(true);
    if (report.groups.length === 0) {
      saveGroups([newCondensedGroup("")]);
    }
    toast.message(tr("Nommez le groupe, puis cochez les variables à y regrouper.", "Name the group, then tick the variables to put in it."));
  }

  function addGroup() {
    setEditingGroups(true);
    saveGroups([...report.groups, newCondensedGroup("")]);
  }

  function renameGroup(id: string, name: string) {
    saveGroups(report.groups.map((group) => (group.id === id ? { ...group, name } : group)));
  }

  function toggleGroupVariable(groupId: string, name: string, checked: boolean) {
    saveGroups(
      report.groups.map((group) => {
        if (group.id === groupId) {
          const variables = checked
            ? [...group.variables, name]
            : group.variables.filter((item) => item !== name);
          return { ...group, variables };
        }
        if (checked) {
          return { ...group, variables: group.variables.filter((item) => item !== name) };
        }
        return group;
      }),
    );
  }

  function removeGroup(id: string) {
    const next = report.groups.filter((group) => group.id !== id);
    saveGroups(next);
    if (next.length === 0) setEditingGroups(false);
  }

  function regenerateIntro() {
    const intro = report.blocks.find((block) => block.kind === "text");
    if (!intro) {
      insert("text", 1);
      return;
    }
    updateBlock(intro.id, { title: tr("Synthèse", "Summary"), body: draftNarrative(project) });
    toast.success(tr("Paragraphe de synthèse mis à jour. Vous pouvez le réécrire.", "Summary paragraph updated. You can rewrite it."));
  }

  function trackExport(format: string, filename: string) {
    onChange({
      ...fullProject,
      report,
      exportHistory: [
        {
          id: uid("exp"),
          format,
          filename,
          rows: project.clean.table.rowCount,
          createdAt: nowIso(),
        },
        ...project.exportHistory,
      ],
    });
  }

  async function exportOffice(kind: "docx" | "pptx" | "xlsx") {
    try {
      const images =
        kind === "xlsx" ? {} : await capturePreviewImages(report.blocks.map((block) => block.id));
      const model = buildReportModel(project, images);
      const filename = `${project.dataset.name}_rapport.${kind}`;
      const blob =
        kind === "docx" ? reportDocx(model) : kind === "pptx" ? reportPptx(model) : reportXlsx(model);
      downloadBlob(filename, blob);
      trackExport(kind, filename);
      const labels = { docx: "Word", pptx: "PowerPoint", xlsx: "Excel" };
      toast.success(tr(`Rapport ${labels[kind]} téléchargé.`, `${labels[kind]} report downloaded.`));
    } catch {
      toast.error(tr("L'export a échoué. Réessayez ou utilisez HTML / PDF.", "The export failed. Try again or use HTML / PDF."));
    }
  }

  /** Même contenu que Word : titres, textes, tableaux et graphiques, sur fond blanc. */
  async function printableHtml() {
    const images = await capturePreviewImages(report.blocks.map((block) => block.id));
    return reportPrintHtml(buildReportModel(project, images));
  }

  async function openPreview() {
    // Les notifications passeraient par-dessus les boutons de l'aperçu.
    toast.dismiss();
    setPreviewing(true);
    try {
      setPreviewHtml(await printableHtml());
    } catch {
      toast.error(tr("L'aperçu a échoué. Réessayez.", "The preview failed. Try again."));
    } finally {
      setPreviewing(false);
    }
  }

  async function exportHtml() {
    try {
      const html = await printableHtml();
      const filename = `${project.dataset.name}_rapport.html`;
      downloadText(filename, html, "text/html");
      trackExport("html", filename);
      toast.success(tr("Rapport HTML téléchargé (tableaux et graphiques inclus).", "HTML report downloaded (tables and charts included)."));
    } catch {
      toast.error(tr("L'export HTML a échoué. Réessayez.", "The HTML export failed. Try again."));
    }
  }

  async function exportPdf() {
    try {
      printReportHtml(await printableHtml());
      trackExport("pdf", `${project.dataset.name}_rapport.pdf`);
      toast.success(tr("Choisissez « Enregistrer en PDF » dans la fenêtre d'impression.", "Choose “Save as PDF” in the print window."));
    } catch {
      toast.error(tr("L'impression a échoué. Réessayez ou utilisez l'export Word.", "Printing failed. Try again or use the Word export."));
    }
  }

  function onPaletteDrag(kind: ReportBlockKind, event: DragEvent) {
    event.dataTransfer.setData("application/x-omni-block", kind);
    event.dataTransfer.setData("text/plain", `block:${kind}`);
    event.dataTransfer.effectAllowed = "copy";
  }

  function onCanvasDragOver(index: number, event: DragEvent) {
    event.preventDefault();
    setDropIndex(index);
  }

  function onCanvasDrop(index: number, event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    const plain = event.dataTransfer.getData("text/plain");
    const kind = (event.dataTransfer.getData("application/x-omni-block") ||
      (plain.startsWith("block:") ? plain.slice(6) : "")) as ReportBlockKind;
    const from =
      event.dataTransfer.getData("application/x-omni-index") ||
      (plain.startsWith("index:") ? plain.slice(6) : "");
    setDropIndex(null);
    if (from) {
      moveBlock(Number(from), index);
      return;
    }
    if (kind) insert(kind, index);
  }

  const factors = project.codebook.filter(
    (variable) => variable.type === "categorical" || variable.type === "binary",
  );
  const numerics = project.codebook.filter((variable) => variable.type === "numeric");

  function exportButtons(size: "default" | "sm" = "default") {
    return (
      <>
            <Button
              type="button"
              size={size}
              variant="accent"
              disabled={computing || previewing}
              aria-busy={previewing}
              tip={tr("Voir le rapport exactement comme il sera exporté (Word, PDF), avant de le télécharger", "See the report exactly as it will be exported (Word, PDF), before downloading it")}
              onClick={() => void openPreview()}
            >
              {previewing ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
              {tr("Aperçu", "Preview")}
            </Button>
            <Button type="button" size={size} variant="outline" disabled={computing} tip={tr("Télécharger le rapport en document Word (.docx), avec tableaux et graphiques", "Download the report as a Word document (.docx), with tables and charts")} onClick={() => void exportOffice("docx")}>
              <FileText className="size-4" />
              Word
            </Button>
            <Button type="button" size={size} variant="outline" disabled={computing} tip={tr("Télécharger le rapport en présentation PowerPoint (.pptx), une diapositive par section", "Download the report as a PowerPoint deck (.pptx), one slide per section")} onClick={() => void exportOffice("pptx")}>
              <Presentation className="size-4" />
              PowerPoint
            </Button>
            <Button type="button" size={size} variant="outline" disabled={computing} tip={tr("Télécharger le rapport en classeur Excel (.xlsx), un onglet par tableau", "Download the report as an Excel workbook (.xlsx), one sheet per table")} onClick={() => void exportOffice("xlsx")}>
              <FileSpreadsheet className="size-4" />
              Excel
            </Button>
            <Button type="button" size={size} variant="outline" disabled={computing} tip={tr("Télécharger le rapport en page web autonome (.html), lisible dans tout navigateur", "Download the report as a standalone web page (.html), readable in any browser")} onClick={() => void exportHtml()}>
              HTML
            </Button>
            <Button type="button" size={size} variant="outline" disabled={computing} tip={tr("Ouvrir la version imprimable ; choisissez « Enregistrer en PDF » pour obtenir un PDF", "Open the print version; choose “Save as PDF” to get a PDF")} onClick={() => void exportPdf()}>
              <Printer className="size-4" />
              {tr("Imprimer / PDF", "Print / PDF")}
            </Button>
      </>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr] animate-fade-in">
      {/* Fixe sous l'en-tête et la barre d'onglets (≈ 146 px) : les blocs restent à portée en bas d'un long rapport. */}
      <aside className="no-print space-y-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
        <Card className="p-4">
          <HeadingWithHelp help={HELP.report.blocks}>{tr("Blocs à glisser", "Blocks to drag")}</HeadingWithHelp>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {tr("Glissez un graphique ou un paragraphe dans le rapport, ou utilisez Ajouter.", "Drag a chart or a paragraph into the report, or use Add.")}
          </p>
          <div className="mt-3 space-y-2">
            {palette().map((item) => (
              <div
                key={item.kind}
                draggable
                onDragStart={(event) => onPaletteDrag(item.kind, event)}
                className="flex min-h-11 cursor-grab items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs active:cursor-grabbing"
              >
                <span>
                  <span className="block font-semibold">{item.label}</span>
                  <span className="text-muted-foreground">{item.hint}</span>
                </span>
                <button
                  type="button"
                  className="min-h-11 min-w-11 text-cyan-500"
                  aria-label={tr(`Ajouter ${item.label}`, `Add ${item.label}`)}
                  {...tipProps(tr("Ajouter ce bloc à la fin du rapport (vous pouvez aussi le glisser)", "Add this block at the end of the report (you can also drag it)"))} onClick={() => insert(item.kind)}
                >
                  <Plus className="mx-auto size-4" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      </aside>

      <div className="space-y-4">
        {/* Replié (par défaut) : une ligne fixe sous la barre d'onglets, Aperçu et exports toujours à portée.
            Déplié pour régler titre et auteurs : il défile normalement et ne cache pas le rapport. */}
        <Card
          className={cn(
            "no-print space-y-3 p-4",
            !writerOpen && "sticky top-16 lg:top-3 z-20 bg-card/95 py-3 shadow-lg backdrop-blur",
          )}
          data-testid="report-writer-card"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-black">
                <FileText className="size-5 text-cyan-500" />
                {tr("Rédacteur de rapport", "Report writer")}
                <FieldHelp text={HELP.panels.reportWriter} label={tr("Aide : rédacteur de rapport", "Help: report writer")} />
              </h2>
              <p className={writerOpen ? "text-xs text-muted-foreground" : "sr-only"}>
                {tr("Rédigez, insérez des graphiques, condensez les dizaines de variables, puis exportez Word, PowerPoint, Excel, HTML ou PDF.", "Write, insert charts, condense dozens of variables, then export to Word, PowerPoint, Excel, HTML or PDF.")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={project.codebook.length > 12 ? "amber" : "cyan"}>
                {project.codebook.length} variables
                {report.groups.length ? ` · ${report.groups.length} ${tr("groupe", "group")}${report.groups.length > 1 ? "s" : ""}` : ""}
              </Badge>
              <CollapseToggle
                open={writerOpen}
                onToggle={() => setWriterOpen(!writerOpen)}
                controls="report-writer-body"
                name={tr("le rédacteur", "the writer")}
              />
            </div>
          </div>
          {!writerOpen && <div className="flex flex-wrap items-center gap-2">{exportButtons("sm")}</div>}
          {writerOpen && (
          <div id="report-writer-body" className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <LabelWithHelp htmlFor="rep-title" help={HELP.report.title}>
                {tr("Titre du rapport", "Report title")}
              </LabelWithHelp>
              <Input
                id="rep-title"
                value={report.title}
                onChange={(e) => save({ ...report, title: e.target.value })}
              />
            </div>
            <div>
              <LabelWithHelp htmlFor="rep-sub" help={HELP.report.subtitle}>
                {tr("Sous-titre", "Subtitle")}
              </LabelWithHelp>
              <Input
                id="rep-sub"
                value={report.subtitle}
                onChange={(e) => save({ ...report, subtitle: e.target.value })}
              />
            </div>
            <div>
              <LabelWithHelp htmlFor="rep-auth" help={HELP.report.authors}>
                {tr("Auteur·es", "Authors")}
              </LabelWithHelp>
              <Input
                id="rep-auth"
                placeholder={tr("Équipe, laboratoire", "Team, laboratory")}
                value={report.authors}
                onChange={(e) => save({ ...report, authors: e.target.value })}
              />
            </div>
          </div>
          {project.codebook.length > 12 && report.groups.length === 0 && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              {tr("Beaucoup de variables : vous pouvez les condenser sous des noms que vous choisissez, pour alléger le rapport.", "Many variables: you can condense them under names you choose, to keep the report light.")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" tip={tr("Regrouper plusieurs variables sous un nom que vous choisissez, pour alléger le rapport", "Group several variables under a name you choose, to keep the report short")} onClick={report.groups.length ? addGroup : inviteCondense}>
              <Sparkles className="size-4" />
              {report.groups.length ? tr("Ajouter un groupe condensé", "Add a condensed group") : tr("Condenser des variables", "Condense variables")}
            </Button>
            <FieldHelp text={HELP.report.groups} label={tr("Aide condensation", "Condensing help")} />
            <Button type="button" variant="outline" tip={tr("Réécrire le texte de synthèse à partir des données actuelles", "Rewrite the summary text from the current data")} onClick={regenerateIntro}>
              <Type className="size-4" />
              {tr("Générer la synthèse", "Generate the summary")}
            </Button>
            {exportButtons()}
            <Button type="button" variant="ghost" tip={tr("Remplacer le rapport actuel par le modèle de départ (vos modifications seront perdues)", "Replace the current report with the starting template (your changes will be lost)")} onClick={() => save(defaultReport(project))}>
              {tr("Réinitialiser le modèle", "Reset the template")}
            </Button>
          </div>
          </div>
          )}
        </Card>

        {(editingGroups || report.groups.length > 0) && (
          <Card className="no-print space-y-4 p-4">
            <div>
              <HeadingWithHelp help={HELP.report.groups}>{tr("Groupes condensés", "Condensed groups")}</HeadingWithHelp>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Donnez un nom à chaque groupe, puis cochez les variables qu'il représente. Les variables non cochées restent listées une à une dans le rapport.", "Name each group, then tick the variables it stands for. Unticked variables stay listed one by one in the report.")}
              </p>
            </div>
            <div>
              <LabelWithHelp
                htmlFor="grp-filter"
                help={tr("Filtre la liste pour cocher plus vite les variables à regrouper.", "Filters the list so you can tick the variables to group faster.")}
              >
                {tr("Filtrer les variables", "Filter variables")}
              </LabelWithHelp>
              <Input
                id="grp-filter"
                value={variableFilter}
                onChange={(e) => setVariableFilter(e.target.value)}
                placeholder={tr("Nom ou libellé…", "Name or label…")}
              />
            </div>
            {report.groups.map((group, index) => {
              const query = variableFilter.trim().toLowerCase();
              const visibleVars = project.codebook.filter((variable) => {
                if (!query) return true;
                return (
                  variable.name.toLowerCase().includes(query) || variable.label.toLowerCase().includes(query)
                );
              });
              return (
                <div key={group.id} className="space-y-3 rounded-xl border border-border bg-background p-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="min-w-[12rem] flex-1">
                      <LabelWithHelp
                        htmlFor={`grp-name-${group.id}`}
                        help={tr("Nom affiché dans le rapport à la place de la liste longue de variables.", "Name shown in the report instead of the long list of variables.")}
                      >
                        {tr("Nom du groupe condensé", "Condensed group name")} {report.groups.length > 1 ? index + 1 : ""}
                      </LabelWithHelp>
                      <Input
                        id={`grp-name-${group.id}`}
                        value={group.name}
                        onChange={(e) => renameGroup(group.id, e.target.value)}
                        placeholder={tr("ex. Profil socio-démographique", "e.g. Socio-demographic profile")}
                      />
                    </div>
                    <Badge tone={group.variables.length ? "cyan" : "slate"}>
                      {group.variables.length} variable{group.variables.length > 1 ? "s" : ""}
                    </Badge>
                  </div>
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-muted-foreground">
                      {tr("Variables de ce groupe", "Variables in this group")}
                    </legend>
                    <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
                      {visibleVars.map((variable) => {
                        const owner = report.groups.find(
                          (item) => item.id !== group.id && item.variables.includes(variable.name),
                        );
                        const checked = group.variables.includes(variable.name);
                        return (
                          <label
                            key={variable.name}
                            className="flex min-h-11 items-start gap-2 rounded-lg px-2 py-1 text-xs hover:bg-muted"
                          >
                            <input
                              type="checkbox"
                              className="mt-1 size-4 accent-cyan-500"
                              checked={checked}
                              disabled={Boolean(owner)}
                              onChange={(e) => toggleGroupVariable(group.id, variable.name, e.target.checked)}
                            />
                            <span className="min-w-0 flex-1">
                              <TruncatedText text={variable.name} className="font-mono font-semibold" />
                              <TruncatedText text={variable.label} className="text-muted-foreground" />
                              {owner ? (
                                <span className="block text-amber-600 dark:text-amber-400">
                                  {tr(
                                    `Déjà dans « ${owner.name.trim() || "un autre groupe"} »`,
                                    `Already in “${owner.name.trim() || "another group"}”`,
                                  )}
                                </span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    {visibleVars.length === 0 && (
                      <p className="text-xs text-muted-foreground">{tr("Aucune variable ne correspond au filtre.", "No variable matches the filter.")}</p>
                    )}
                  </fieldset>
                  <Button type="button" variant="ghost" tip={tr("Supprimer ce groupe ; les variables redeviennent séparées", "Delete this group; the variables become separate again")} onClick={() => removeGroup(group.id)}>
                    <Trash2 className="size-4" />
                    {tr("Supprimer ce groupe", "Delete this group")}
                  </Button>
                </div>
              );
            })}
            <Button type="button" tip={tr("Ajouter un nouveau groupe de variables condensées", "Add a new group of condensed variables")} variant="outline" onClick={addGroup}>
              <Plus className="size-4" />
              {tr("Ajouter un groupe condensé", "Add a condensed group")}
            </Button>
          </Card>
        )}

        <div
          id="report-preview"
          className="report-sheet space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-8"
          onDragOver={(event) => {
            event.preventDefault();
          }}
          onDrop={(event) => onCanvasDrop(report.blocks.length, event)}
        >
          <header className="border-b border-border pb-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-500">DataClira</p>
            <h1 className="mt-1 text-2xl font-black">{report.title}</h1>
            <p className="text-sm text-muted-foreground">
              {report.subtitle}
              {report.authors ? ` · ${report.authors}` : ""}
            </p>
          </header>

          {report.blocks.map((block, index) => (
            <div key={block.id}>
              {dropIndex === index && (
                <div className="mb-2 h-1 rounded-full bg-cyan-500" aria-hidden />
              )}
              <article
                className="group rounded-2xl border border-transparent p-2 hover:border-border"
                onDragOver={(event) => onCanvasDragOver(index, event)}
                onDrop={(event) => onCanvasDrop(index, event)}
                onDragEnd={() => setDropIndex(null)}
              >
                <div className="no-print mb-2 flex flex-wrap items-center justify-between gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                  <span
                    className="flex cursor-grab items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground active:cursor-grabbing"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("application/x-omni-index", String(index));
                      event.dataTransfer.setData("text/plain", `index:${index}`);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                  >
                    <GripVertical className="size-4" />
                    {palette().find((item) => item.kind === block.kind)?.label}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {block.kind === "kpis" && (
                      <Button
                        type="button"
                        size="sm"
                        variant={editingKpis === block.id ? "default" : "outline"}
                        aria-expanded={editingKpis === block.id}
                        onClick={() => setEditingKpis(editingKpis === block.id ? null : block.id)}
                        tip={HELP.report.kpiPicker}
                      >
                        <SlidersHorizontal className="size-3.5" />
                        {editingKpis === block.id ? tr("Fermer le choix", "Close") : tr("Choisir les indicateurs", "Choose indicators")}
                      </Button>
                    )}
                    {(block.kind === "histogram" || block.kind === "frequencies" || block.kind === "crosstab") && (
                      <Button
                        type="button"
                        size="sm"
                        variant={block.insights === false ? "outline" : "default"}
                        aria-pressed={block.insights !== false}
                        onClick={() => updateBlock(block.id, { insights: block.insights === false })}
                        tip={tr("Afficher ou masquer les phrases de lecture des données sous le graphique", "Show or hide the data-reading sentences under the chart")}
                      >
                        <Lightbulb className="size-3.5" />
                        {tr("Lecture auto", "Auto reading")}
                      </Button>
                    )}
                    {block.kind === "histogram" && (
                      <select
                        className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                        value={block.variable ?? ""}
                        onChange={(e) => updateBlock(block.id, { variable: e.target.value })}
                        aria-label={tr("Variable de l'histogramme", "Histogram variable")}
                      >
                        {numerics.map((variable) => (
                          <option key={variable.name} value={variable.name}>
                            {variable.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {block.kind === "frequencies" && (
                      <select
                        className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                        value={block.variable ?? ""}
                        onChange={(e) => updateBlock(block.id, { variable: e.target.value })}
                        aria-label={tr("Variable des fréquences", "Frequencies variable")}
                      >
                        {factors.map((variable) => (
                          <option key={variable.name} value={variable.name}>
                            {variable.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {block.kind === "crosstab" && (
                      <>
                        <select
                          className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                          value={block.variable ?? ""}
                          onChange={(e) => updateBlock(block.id, { variable: e.target.value })}
                          aria-label={tr("Variable en ligne", "Row variable")}
                        >
                          {factors.map((variable) => (
                            <option key={variable.name} value={variable.name}>
                              {variable.name}
                            </option>
                          ))}
                        </select>
                        <select
                          className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                          value={block.variable2 ?? ""}
                          onChange={(e) => updateBlock(block.id, { variable2: e.target.value })}
                          aria-label={tr("Variable en colonne", "Column variable")}
                        >
                          {factors.map((variable) => (
                            <option key={variable.name} value={variable.name}>
                              {variable.name}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={tr("Supprimer le bloc", "Delete the block")}
                      tip={tr("Retirer ce bloc du rapport", "Remove this block from the report")} onClick={() => removeBlock(block.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                {block.kind === "heading" && (
                  <input
                    className="w-full bg-transparent text-xl font-black outline-none"
                    value={block.body ?? ""}
                    onChange={(e) => updateBlock(block.id, { body: e.target.value })}
                    aria-label={tr("Titre de section", "Section heading")}
                  />
                )}
                {block.kind === "text" && (
                  <div className="space-y-2">
                    <input
                      className="w-full bg-transparent text-sm font-bold outline-none"
                      value={block.title ?? ""}
                      onChange={(e) => updateBlock(block.id, { title: e.target.value })}
                      aria-label={tr("Titre du paragraphe", "Paragraph title")}
                    />
                    <Textarea
                      value={block.body ?? ""}
                      onChange={(e) => updateBlock(block.id, { body: e.target.value })}
                      className="min-h-28 text-sm leading-7"
                      aria-label={tr("Corps du paragraphe", "Paragraph body")}
                    />
                  </div>
                )}
                {block.kind !== "heading" && block.kind !== "text" && (
                  <div>
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
                      <BarChart3 className="size-4 text-cyan-500" />
                      {palette().find((item) => item.kind === block.kind)?.label}
                      <FieldHelp
                        text={REPORT_BLOCK_HELP[block.kind]}
                        label={tr(`Aide : bloc ${palette().find((item) => item.kind === block.kind)?.label ?? ""}`, `Help: ${palette().find((item) => item.kind === block.kind)?.label ?? ""} block`)}
                      />
                    </h3>
                    {block.kind === "kpis" && editingKpis === block.id && (
                      <KpiPicker
                        project={project}
                        block={shownBlocks.get(block.id) ?? block}
                        onChange={(kpis) => updateBlock(block.id, { kpis })}
                      />
                    )}
                    <ReportBlockView
                      project={project}
                      block={shownBlocks.get(block.id) ?? block}
                      onEditInsights={(lines) => editInsights(block.id, lines)}
                    />
                  </div>
                )}
              </article>
            </div>
          ))}
          <div
            className={`no-print rounded-xl border border-dashed px-3 py-4 text-center text-[11px] text-muted-foreground ${
              dropIndex === report.blocks.length ? "border-cyan-500 text-cyan-500" : "border-border"
            }`}
            onDragOver={(event) => onCanvasDragOver(report.blocks.length, event)}
            onDrop={(event) => onCanvasDrop(report.blocks.length, event)}
          >
            <p>{tr("Déposez un graphique ou un paragraphe ici, ou ajoutez-le directement :", "Drop a chart or a paragraph here, or add it directly:")}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {palette().map((item) => (
                <Button
                  key={item.kind}
                  type="button"
                  variant="outline"
                  size="sm"
                  tip={tr(`Ajouter « ${item.label} » à la fin du rapport`, `Add “${item.label}” at the end of the report`)}
                  onClick={() => insert(item.kind)}
                >
                  <Plus className="size-4" />
                  {item.label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </div>
      {previewHtml !== null && (
        <ReportPreview html={previewHtml} onClose={() => setPreviewHtml(null)} onPrint={() => void exportPdf()} />
      )}
    </div>
  );
}

/** Aperçu plein écran : la page imprimable exacte (mêmes tableaux et graphiques que l'export). */
function ReportPreview({ html, onClose, onPrint }: { html: string; onClose: () => void; onPrint: () => void }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr("Aperçu du rapport", "Report preview")}
      className="no-print fixed inset-0 z-100 flex flex-col bg-slate-950/80 p-2 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 rounded-t-2xl border border-border bg-card px-4 py-2">
        <p className="text-sm font-bold">
          {tr("Aperçu du rapport", "Report preview")}
          <span className="ml-2 font-normal text-muted-foreground">{tr("tel qu'il sera exporté", "as it will be exported")}</span>
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            tip={tr("Ouvrir la version imprimable ; choisissez « Enregistrer en PDF » pour obtenir un PDF", "Open the print version; choose “Save as PDF” to get a PDF")}
            onClick={onPrint}
          >
            <Printer className="size-4" />
            {tr("Imprimer / PDF", "Print / PDF")}
          </Button>
          <Button
            type="button"
            size="sm"
            autoFocus
            tip={tr("Fermer l'aperçu et revenir au rédacteur (touche Échap)", "Close the preview and go back to the writer (Esc key)")}
            onClick={onClose}
          >
            <X className="size-4" />
            {tr("Fermer", "Close")}
          </Button>
        </div>
      </div>
      <iframe
        title={tr("Aperçu du rapport", "Report preview")}
        srcDoc={html}
        sandbox=""
        className="mx-auto w-full max-w-5xl flex-1 rounded-b-2xl border border-t-0 border-border bg-white"
      />
    </div>
  );
}
