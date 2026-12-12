"use client";

import { useEffect, useState, type DragEvent } from "react";
import {
  BarChart3,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Plus,
  Presentation,
  Printer,
  Sparkles,
  Trash2,
  Type,
} from "lucide-react";
import { toast } from "sonner";
import { ReportBlockView } from "@/components/workbench/report-charts";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { FieldHelp, HeadingWithHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Textarea } from "@/components/ui/input";
import { HELP } from "@/lib/help/copy";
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
import { downloadBlob, downloadText, nowIso, uid } from "@/lib/utils";
import type { Project, ReportBlock, ReportBlockKind, ReportCondensedGroup, ReportDocument } from "@/types";

const PALETTE: Array<{ kind: ReportBlockKind; label: string; hint: string }> = [
  { kind: "heading", label: "Titre", hint: "Titre de section" },
  { kind: "text", label: "Paragraphe", hint: "Texte libre, rédigeable" },
  { kind: "kpis", label: "Indicateurs", hint: "N, P, qualité" },
  { kind: "completeness", label: "Complétude", hint: "Barres / groupes" },
  { kind: "histogram", label: "Histogramme", hint: "Distribution numérique" },
  { kind: "frequencies", label: "Fréquences", hint: "Camembert en barres" },
  { kind: "crosstab", label: "Tableau croisé", hint: "Deux facteurs" },
  { kind: "codebook", label: "Dictionnaire", hint: "Variables ou groupes" },
  { kind: "rules", label: "Pipeline", hint: "Règles appliquées" },
];

export function ReportBuilder({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const report = ensureReport(project);
  /** Exports bloqués tant que le nettoyage tourne : pas de rapport sur un état périmé. */
  const computing = usePipelineStatus(project.id)?.state === "running";
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [editingGroups, setEditingGroups] = useState(false);
  const [variableFilter, setVariableFilter] = useState("");

  useEffect(() => {
    if (!project.report) {
      onChange({ ...project, report: defaultReport(project), updatedAt: nowIso() });
    }
  }, [project.id, project.report, project, onChange]);

  function save(next: ReportDocument) {
    onChange({ ...project, report: next, updatedAt: nowIso() });
  }

  function insert(kind: ReportBlockKind, at = report.blocks.length) {
    const blocks = [...report.blocks];
    blocks.splice(at, 0, newBlock(kind, project));
    save({ ...report, blocks });
    toast.success("Bloc ajouté au rapport.");
  }

  function updateBlock(id: string, patch: Partial<ReportBlock>) {
    save({
      ...report,
      blocks: report.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)),
    });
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
    toast.message("Nommez le groupe, puis cochez les variables à y regrouper.");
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
    updateBlock(intro.id, { title: "Synthèse", body: draftNarrative(project) });
    toast.success("Paragraphe de synthèse mis à jour. Vous pouvez le réécrire.");
  }

  function trackExport(format: string, filename: string) {
    onChange({
      ...project,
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
      toast.success(`Rapport ${labels[kind]} téléchargé.`);
    } catch {
      toast.error("L'export a échoué. Réessayez ou utilisez HTML / PDF.");
    }
  }

  /** Même contenu que Word : titres, textes, tableaux et graphiques, sur fond blanc. */
  async function printableHtml() {
    const images = await capturePreviewImages(report.blocks.map((block) => block.id));
    return reportPrintHtml(buildReportModel(project, images));
  }

  async function exportHtml() {
    try {
      const html = await printableHtml();
      const filename = `${project.dataset.name}_rapport.html`;
      downloadText(filename, html, "text/html");
      trackExport("html", filename);
      toast.success("Rapport HTML téléchargé (tableaux et graphiques inclus).");
    } catch {
      toast.error("L'export HTML a échoué. Réessayez.");
    }
  }

  async function exportPdf() {
    try {
      printReportHtml(await printableHtml());
      trackExport("pdf", `${project.dataset.name}_rapport.pdf`);
      toast.success("Choisissez « Enregistrer en PDF » dans la fenêtre d'impression.");
    } catch {
      toast.error("L'impression a échoué. Réessayez ou utilisez l'export Word.");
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

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr] animate-fade-in">
      <aside className="no-print space-y-3 lg:sticky lg:top-20 lg:self-start">
        <Card className="p-4">
          <HeadingWithHelp help={HELP.report.blocks}>Blocs à glisser</HeadingWithHelp>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Glissez un graphique ou un paragraphe dans le rapport, ou utilisez Ajouter.
          </p>
          <div className="mt-3 space-y-2">
            {PALETTE.map((item) => (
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
                  aria-label={`Ajouter ${item.label}`}
                  onClick={() => insert(item.kind)}
                >
                  <Plus className="mx-auto size-4" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      </aside>

      <div className="space-y-4">
        <Card className="no-print space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-black">
                <FileText className="size-5 text-cyan-500" />
                Rédacteur de rapport
              </h2>
              <p className="text-xs text-muted-foreground">
                Rédigez, insérez des graphiques, condensez les dizaines de variables, puis exportez Word, PowerPoint, Excel, HTML ou PDF.
              </p>
            </div>
            <Badge tone={project.codebook.length > 12 ? "amber" : "cyan"}>
              {project.codebook.length} variables
              {report.groups.length ? ` · ${report.groups.length} groupe${report.groups.length > 1 ? "s" : ""}` : ""}
            </Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <LabelWithHelp htmlFor="rep-title" help={HELP.report.title}>
                Titre du rapport
              </LabelWithHelp>
              <Input
                id="rep-title"
                value={report.title}
                onChange={(e) => save({ ...report, title: e.target.value })}
              />
            </div>
            <div>
              <LabelWithHelp htmlFor="rep-sub" help={HELP.report.subtitle}>
                Sous-titre
              </LabelWithHelp>
              <Input
                id="rep-sub"
                value={report.subtitle}
                onChange={(e) => save({ ...report, subtitle: e.target.value })}
              />
            </div>
            <div>
              <LabelWithHelp htmlFor="rep-auth" help={HELP.report.authors}>
                Auteur·es
              </LabelWithHelp>
              <Input
                id="rep-auth"
                placeholder="Équipe, laboratoire"
                value={report.authors}
                onChange={(e) => save({ ...report, authors: e.target.value })}
              />
            </div>
          </div>
          {project.codebook.length > 12 && report.groups.length === 0 && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Beaucoup de variables : vous pouvez les condenser sous des noms que vous choisissez, pour alléger le
              rapport.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={report.groups.length ? addGroup : inviteCondense}>
              <Sparkles className="size-4" />
              {report.groups.length ? "Ajouter un groupe condensé" : "Condenser des variables"}
            </Button>
            <FieldHelp text={HELP.report.groups} label="Aide condensation" />
            <Button type="button" variant="outline" onClick={regenerateIntro}>
              <Type className="size-4" />
              Générer la synthèse
            </Button>
            <Button type="button" variant="outline" disabled={computing} onClick={() => void exportOffice("docx")}>
              <FileText className="size-4" />
              Word
            </Button>
            <Button type="button" variant="outline" disabled={computing} onClick={() => void exportOffice("pptx")}>
              <Presentation className="size-4" />
              PowerPoint
            </Button>
            <Button type="button" variant="outline" disabled={computing} onClick={() => void exportOffice("xlsx")}>
              <FileSpreadsheet className="size-4" />
              Excel
            </Button>
            <Button type="button" variant="outline" disabled={computing} onClick={() => void exportHtml()}>
              HTML
            </Button>
            <Button type="button" variant="outline" disabled={computing} onClick={() => void exportPdf()}>
              <Printer className="size-4" />
              Imprimer / PDF
            </Button>
            <Button type="button" variant="ghost" onClick={() => save(defaultReport(project))}>
              Réinitialiser le modèle
            </Button>
          </div>
        </Card>

        {(editingGroups || report.groups.length > 0) && (
          <Card className="no-print space-y-4 p-4">
            <div>
              <HeadingWithHelp help={HELP.report.groups}>Groupes condensés</HeadingWithHelp>
              <p className="mt-1 text-xs text-muted-foreground">
                Donnez un nom à chaque groupe, puis cochez les variables qu&apos;il représente. Les variables non
                cochées restent listées une à une dans le rapport.
              </p>
            </div>
            <div>
              <LabelWithHelp
                htmlFor="grp-filter"
                help="Filtre la liste pour cocher plus vite les variables à regrouper."
              >
                Filtrer les variables
              </LabelWithHelp>
              <Input
                id="grp-filter"
                value={variableFilter}
                onChange={(e) => setVariableFilter(e.target.value)}
                placeholder="Nom ou libellé…"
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
                        help="Nom affiché dans le rapport à la place de la liste longue de variables."
                      >
                        Nom du groupe condensé {report.groups.length > 1 ? index + 1 : ""}
                      </LabelWithHelp>
                      <Input
                        id={`grp-name-${group.id}`}
                        value={group.name}
                        onChange={(e) => renameGroup(group.id, e.target.value)}
                        placeholder="ex. Profil socio-démographique"
                      />
                    </div>
                    <Badge tone={group.variables.length ? "cyan" : "slate"}>
                      {group.variables.length} variable{group.variables.length > 1 ? "s" : ""}
                    </Badge>
                  </div>
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-muted-foreground">
                      Variables de ce groupe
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
                            <span>
                              <span className="font-mono font-semibold">{variable.name}</span>
                              <span className="block text-muted-foreground">{variable.label}</span>
                              {owner ? (
                                <span className="block text-amber-600 dark:text-amber-400">
                                  Déjà dans « {owner.name.trim() || "un autre groupe"} »
                                </span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    {visibleVars.length === 0 && (
                      <p className="text-xs text-muted-foreground">Aucune variable ne correspond au filtre.</p>
                    )}
                  </fieldset>
                  <Button type="button" variant="ghost" onClick={() => removeGroup(group.id)}>
                    <Trash2 className="size-4" />
                    Supprimer ce groupe
                  </Button>
                </div>
              );
            })}
            <Button type="button" variant="outline" onClick={addGroup}>
              <Plus className="size-4" />
              Ajouter un groupe condensé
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
                    {PALETTE.find((item) => item.kind === block.kind)?.label}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {block.kind === "histogram" && (
                      <select
                        className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
                        value={block.variable ?? ""}
                        onChange={(e) => updateBlock(block.id, { variable: e.target.value })}
                        aria-label="Variable de l'histogramme"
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
                        aria-label="Variable des fréquences"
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
                          aria-label="Variable en ligne"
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
                          aria-label="Variable en colonne"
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
                      aria-label="Supprimer le bloc"
                      onClick={() => removeBlock(block.id)}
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
                    aria-label="Titre de section"
                  />
                )}
                {block.kind === "text" && (
                  <div className="space-y-2">
                    <input
                      className="w-full bg-transparent text-sm font-bold outline-none"
                      value={block.title ?? ""}
                      onChange={(e) => updateBlock(block.id, { title: e.target.value })}
                      aria-label="Titre du paragraphe"
                    />
                    <Textarea
                      value={block.body ?? ""}
                      onChange={(e) => updateBlock(block.id, { body: e.target.value })}
                      className="min-h-28 text-sm leading-7"
                      aria-label="Corps du paragraphe"
                    />
                  </div>
                )}
                {block.kind !== "heading" && block.kind !== "text" && (
                  <div>
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
                      <BarChart3 className="size-4 text-cyan-500" />
                      {PALETTE.find((item) => item.kind === block.kind)?.label}
                    </h3>
                    <ReportBlockView project={project} block={block} />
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
            Déposez un graphique ou un paragraphe ici
          </div>
        </div>
      </div>
    </div>
  );
}
