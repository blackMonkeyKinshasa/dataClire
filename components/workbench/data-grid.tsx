"use client";

import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Columns3,
  Download,
  ListFilter,
  Pencil,
  Search,
  Sparkles,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadDataset } from "@/lib/engine/dataset-export";
import {
  acceptImputations,
  anomalyCountsByVariable,
  applyRecommendedTreatments,
  correctCellValue,
  pendingImputations,
  rejectImputations,
  runImputation,
  scanOutliers,
  usePipelineStatus,
  setRuleAction,
  useAppStore,
} from "@/lib/store/app-store";
import { allIndices, isAlertAt, materializeRow } from "@/lib/engine/result";
import { anomaliesByRule, anomalyActions, ruleForAnomaly } from "@/lib/engine/anomaly-actions";
import { cellOf, getColumn } from "@/lib/engine/table";
import { cn } from "@/lib/utils";
import type { CellImputation, CleaningRule, DataRow, Project, RuleAction } from "@/types";
import { formatNumber, tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { tipProps } from "@/components/ui/action-tip";
import { TruncatedText } from "@/components/ui/truncated-text";
import { CollapseToggle, usePersistentOpen } from "@/components/ui/collapsible";

const ROW_H = 34;
const MIN_COL_PX = 96;
const MAX_COL_PX = 280;
const USER_MIN_COL_PX = 56;
const USER_MAX_COL_PX = 640;
const ANOMALIES_COL_PX = 280;
const ID_COL_PX = 78;
const STICKY_ID_KEY = "__id";
const STICKY_ANOMALIES_KEY = "__anomalies";
const OVERSCAN = 6;

type MatrixView = "full" | "anomalies";

export function DataGrid({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const [query, setQuery] = useState("");
  const [anomaliesOnly, setAnomaliesOnly] = useState(false);
  const [view, setView] = useState<MatrixView>("full");
  const [anomalyType, setAnomalyType] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ rowId: number; column: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewport, setViewport] = useState({ w: 900, h: 520 });
  /** Largeurs choisies par l’utilisateur (par-dessus l’estimation automatique). */
  const [widthOverrides, setWidthOverrides] = useState<Record<string, number>>({});
  const [resizingCol, setResizingCol] = useState<string | null>(null);
  const [estimatesOnly, setEstimatesOnly] = useState(false);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(() => new Set());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const editTrigger = useRef<HTMLElement | null>(null);
  const gridId = useId();
  /** Le nettoyage tourne en arrière-plan : actions dépendant des lignes à jour suspendues. */
  const computing = usePipelineStatus(project.id)?.state === "running";
  const scrollFrame = useRef<number | null>(null);
  // Mémoïsés : sans cela, chaque événement de scroll relançait le filtrage complet,
  // la détection des colonnes et l'estimation des largeurs sur toutes les lignes.
  const columns = useMemo(() => project.codebook.map((variable) => variable.name), [project.codebook]);
  const clean = project.clean;
  /** Lignes encore en anomalie (compteur précalculé par le worker). */
  const remainingCount = clean.anomalyRows;
  const everyIndex = useMemo(() => allIndices(clean), [clean]);
  /** La recherche filtre en différé : la saisie reste fluide sur les gros fichiers. */
  const deferredQuery = useDeferredValue(query);
  const pending = useMemo(() => pendingImputations(project), [project]);
  const pendingByCell = useMemo(() => {
    const map = new Map<string, CellImputation>();
    for (const item of pending) map.set(`${item.rowId}:${item.column}`, item);
    return map;
  }, [pending]);
  const pendingRowIds = useMemo(() => new Set(pending.map((item) => item.rowId)), [pending]);
  const pendingCountByRow = useMemo(() => {
    const counts = new Map<number, number>();
    for (const item of pending) {
      counts.set(item.rowId, (counts.get(item.rowId) ?? 0) + 1);
    }
    return counts;
  }, [pending]);
  const byVariable = useMemo(() => anomalyCountsByVariable(project).slice(0, 12), [project]);
  const hasWidthOverrides = Object.keys(widthOverrides).length > 0;

  const anomalySummary = useMemo(() => {
    const counts = new Map<string, number>();
    // Comptage par code de message : aucune liste de chaînes reconstruite par ligne.
    const perCode = new Uint32Array(clean.anomalies.dict.length);
    for (const code of clean.anomalies.codes) perCode[code] += 1;
    clean.anomalies.dict.forEach((message, code) => counts.set(message, perCode[code]));
    return [...counts.entries()]
      .map(([message, count]) => ({ message, count }))
      .sort((a, b) => b.count - a.count);
  }, [clean]);
  /** Type d'anomalie choisi → règle qui le produit : actions « Exclure » / « Mettre en manquant ». */
  const ruleCounts = useMemo(() => anomaliesByRule(project.rules, anomalySummary), [project.rules, anomalySummary]);
  const selectedRule = anomalyType ? ruleForAnomaly(project.rules, anomalyType) : undefined;
  const selectedRuleCount = selectedRule ? (ruleCounts.get(selectedRule.id) ?? { count: 0, messages: 0 }) : null;

  function treatRule(rule: CleaningRule, action: RuleAction, count: number) {
    onChange(setRuleAction(project, rule.id, action));
    setAnomalyType(null);
    const done =
      action === "drop"
        ? tr(`${formatNumber(count)} ligne(s) exclue(s) : « ${rule.name} ».`, `${formatNumber(count)} row(s) excluded: “${rule.name}”.`)
        : action === "recode_missing"
          ? tr(`${formatNumber(count)} valeur(s) mises en manquant : « ${rule.name} ».`, `${formatNumber(count)} value(s) set to missing: “${rule.name}”.`)
          : tr(`Doublons supprimés : « ${rule.name} ».`, `Duplicates removed: “${rule.name}”.`);
    toast.success(done, {
      description: tr("Modifiable à tout moment dans Moteur de règles.", "Can be changed at any time in the Rules engine."),
      action: {
        label: tr("Annuler", "Undo"),
        onClick: () => {
          const latest = useAppStore.getState().projects.find((item) => item.id === project.id) ?? project;
          onChange(setRuleAction(latest, rule.id, "flag"));
        },
      },
    });
  }

  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const onlyAnomalies = anomaliesOnly || view === "anomalies";
    if (!needle && !onlyAnomalies && !estimatesOnly && !anomalyType) return everyIndex;
    const hasPending = pendingByCell.size > 0;
    const { table, anomalies } = clean;
    const typeCode = anomalyType ? anomalies.dict.indexOf(anomalyType) : -1;
    const codeMatches = needle ? anomalies.dict.map((item) => item.toLowerCase().includes(needle)) : [];
    const searchColumns = columns.map((name) => getColumn(table, name));
    const out: number[] = [];
    for (let index = 0; index < table.rowCount; index += 1) {
      const id = table.ids[index];
      const start = anomalies.offsets[index];
      const end = anomalies.offsets[index + 1];
      if (onlyAnomalies && start === end) continue;
      if (estimatesOnly && !pendingRowIds.has(id)) continue;
      if (anomalyType) {
        let found = false;
        for (let k = start; k < end && !found; k += 1) found = anomalies.codes[k] === typeCode;
        if (!found) continue;
      }
      if (needle) {
        let hit = String(id).includes(needle);
        for (let k = start; k < end && !hit; k += 1) hit = codeMatches[anomalies.codes[k]];
        for (let c = 0; c < columns.length && !hit; c += 1) {
          const estimate = hasPending ? pendingByCell.get(`${id}:${columns[c]}`) : undefined;
          const column = searchColumns[c];
          const raw = estimate ? estimate.value : column ? String(cellOf(column, index) ?? "") : "";
          hit = raw.toLowerCase().includes(needle);
        }
        if (!hit) continue;
      }
      out.push(index);
    }
    return out;
  }, [
    clean,
    everyIndex,
    columns,
    deferredQuery,
    anomaliesOnly,
    estimatesOnly,
    view,
    anomalyType,
    pendingRowIds,
    pendingByCell,
  ]);

  const visibleColumns = useMemo(() => {
    if (view !== "anomalies") return columns;
    const flagged = new Set<string>();
    for (const index of filtered) {
      for (const column of columns) {
        if (!flagged.has(column) && isAlertAt(clean, index, column)) flagged.add(column);
      }
    }
    const idLike = columns
      .filter(
        (name) =>
          /^(id|uuid|code|subject)/i.test(name) ||
          name.includes("identifiant") ||
          name.includes("code_unique"),
      )
      .slice(0, 4);
    const flaggedList = columns.filter((name) => flagged.has(name) && !idLike.includes(name));
    const ordered = [...new Set([...idLike, ...flaggedList])];
    return ordered.length ? ordered : columns.slice(0, 8);
  }, [view, columns, filtered, clean]);

  // Estimées sur l'échantillon du jeu complet (et non du filtre) : les colonnes
  // ne « sautent » plus pendant la saisie d'une recherche.
  const autoWidths = useMemo(
    () =>
      estimateColumnWidths(
        visibleColumns,
        Array.from({ length: Math.min(60, clean.table.rowCount) }, (_, index) => materializeRow(clean, index)),
      ),
    [visibleColumns, clean],
  );

  const columnWidths = useMemo(() => {
    const next: Record<string, number> = { ...autoWidths };
    for (const [key, value] of Object.entries(widthOverrides)) {
      if (key === STICKY_ID_KEY || key === STICKY_ANOMALIES_KEY) continue;
      if (key in next || visibleColumns.includes(key)) next[key] = value;
    }
    return next;
  }, [autoWidths, widthOverrides, visibleColumns]);

  const idColW = widthOverrides[STICKY_ID_KEY] ?? ID_COL_PX;
  const anomaliesColW = widthOverrides[STICKY_ANOMALIES_KEY] ?? ANOMALIES_COL_PX;
  const stickyW = idColW + anomaliesColW;

  const colOffsets = useMemo(() => {
    const offsets: number[] = [];
    let x = 0;
    for (const column of visibleColumns) {
      offsets.push(x);
      x += columnWidths[column] ?? MIN_COL_PX;
    }
    return { offsets, total: x };
  }, [visibleColumns, columnWidths]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const sync = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    };
  }, []);

  /** Un seul rendu par frame pendant le défilement, quelle que soit la fréquence des événements. */
  function handleScroll() {
    if (scrollFrame.current !== null) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null;
      const el = scrollerRef.current;
      if (!el) return;
      setScrollTop(el.scrollTop);
      setScrollLeft(el.scrollLeft);
    });
  }

  const rowStart = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const rowEnd = Math.min(
    filtered.length,
    Math.ceil((scrollTop + viewport.h) / ROW_H) + OVERSCAN,
  );
  // Seules les ~30 lignes visibles sont reconstruites en objets, à chaque fenêtre.
  const pageRows = useMemo(() => {
    const out: DataRow[] = [];
    for (let k = rowStart; k < rowEnd; k += 1) out.push(materializeRow(clean, filtered[k]));
    return out;
  }, [clean, filtered, rowStart, rowEnd]);

  const dataViewportLeft = Math.max(0, scrollLeft);
  const dataViewportRight = scrollLeft + Math.max(0, viewport.w - stickyW);
  let colStart = 0;
  let colEnd = visibleColumns.length;
  for (let i = 0; i < colOffsets.offsets.length; i += 1) {
    const left = colOffsets.offsets[i];
    const right = left + (columnWidths[visibleColumns[i]] ?? MIN_COL_PX);
    if (right < dataViewportLeft - 40) colStart = i + 1;
    if (left > dataViewportRight + 40) {
      colEnd = i;
      break;
    }
  }
  colStart = Math.max(0, colStart - 2);
  colEnd = Math.min(visibleColumns.length, colEnd + 2);
  const windowColumns = visibleColumns.slice(colStart, colEnd);
  const windowOffsetX = colOffsets.offsets[colStart] ?? 0;

  function widthFor(column: string) {
    if (column === STICKY_ID_KEY) return idColW;
    if (column === STICKY_ANOMALIES_KEY) return anomaliesColW;
    return columnWidths[column] ?? MIN_COL_PX;
  }

  function startColumnResize(column: string, event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture(pointerId);
    const originX = event.clientX;
    const originW = widthFor(column);
    setResizingCol(column);

    function onMove(ev: PointerEvent) {
      const next = clampWidth(originW + (ev.clientX - originX));
      setWidthOverrides((current) => ({ ...current, [column]: next }));
    }

    function onUp(ev: PointerEvent) {
      handle.releasePointerCapture(ev.pointerId);
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      setResizingCol(null);
    }

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  }

  function nudgeColumnWidth(column: string, delta: number) {
    setWidthOverrides((current) => ({
      ...current,
      [column]: clampWidth(widthFor(column) + delta),
    }));
  }

  function resetColumnWidth(column: string) {
    setWidthOverrides((current) => {
      if (!(column in current)) return current;
      const next = { ...current };
      delete next[column];
      return next;
    });
  }

  function switchView(next: MatrixView) {
    setView(next);
    setExpandedRow(null);
    setEditing(null);
    if (next === "anomalies") setAnomaliesOnly(true);
    scrollerRef.current?.scrollTo({ top: 0, left: 0 });
    setScrollTop(0);
    setScrollLeft(0);
  }

  function treatAll() {
    onChange(applyRecommendedTreatments(project));
    toast.success(tr("Traitements recommandés appliqués.", "Recommended treatments applied."));
  }

  function exportClean(format: "csv" | "xlsx") {
    const mode = clean.anomalyRows ? "treated" : "compliant";
    const result = downloadDataset(project, mode, format);
    toast.success(tr(`${result.filename} téléchargé (${result.rows} lignes).`, `${result.filename} downloaded (${result.rows} rows).`));
  }

  function startEdit(row: DataRow, column: string) {
    // Bouton de la cellule : le focus y revient après la correction (ou sur la grille
    // s'il a disparu parce que la valeur est désormais correcte).
    editTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditing({ rowId: row._id, column });
    setDraft(formatCell(row[column]));
  }

  function closeEdit() {
    setEditing(null);
    requestAnimationFrame(() => {
      const trigger = editTrigger.current;
      editTrigger.current = null;
      if (trigger?.isConnected) trigger.focus();
      else scrollerRef.current?.focus();
    });
  }

  function saveEdit() {
    if (!editing) return;
    const next = correctCellValue(project, {
      rowId: editing.rowId,
      column: editing.column,
      value: draft,
      note: "Correction depuis la Matrice",
    });
    onChange(next);
    toast.success(tr(`Ligne #${editing.rowId} · ${editing.column} corrigée (audit).`, `Row #${editing.rowId} · ${editing.column} corrected (audited).`));
    closeEdit();
  }

  function estimateMissing() {
    const next = runImputation(project);
    const count = pendingImputations(next).length;
    onChange(next);
    setSelectedRows(new Set());
    if (count) {
      setEstimatesOnly(true);
      toast.success(tr(`${formatNumber(count)} estimation(s) à valider (couleur teal).`, `${formatNumber(count)} estimate(s) to review (teal colour).`));
    } else {
      toast.message(tr("Aucune estimation possible pour les manquants actuels.", "No estimate possible for the current missing values."));
    }
  }

  function toggleRowSelected(rowId: number) {
    setSelectedRows((current) => {
      const next = new Set(current);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  function toggleSelectAllPending() {
    const visiblePending: number[] = [];
    for (const index of filtered) {
      const id = clean.table.ids[index];
      if (pendingRowIds.has(id)) visiblePending.push(id);
    }
    setSelectedRows((current) => {
      const allSelected = visiblePending.length > 0 && visiblePending.every((id) => current.has(id));
      if (allSelected) return new Set();
      return new Set(visiblePending);
    });
  }

  function acceptScope(scope: { all?: boolean; rowIds?: number[] }) {
    const next = acceptImputations(project, scope);
    const before = pending.length;
    const after = pendingImputations(next).length;
    onChange(next);
    setSelectedRows(new Set());
    toast.success(tr(`${Math.max(0, before - after)} estimation(s) acceptée(s).`, `${Math.max(0, before - after)} estimate(s) accepted.`));
  }

  function rejectScope(scope: { all?: boolean; rowIds?: number[] }) {
    const next = rejectImputations(project, scope);
    const before = pending.length;
    const after = pendingImputations(next).length;
    onChange(next);
    setSelectedRows(new Set());
    toast.message(tr(`${Math.max(0, before - after)} estimation(s) refusée(s).`, `${Math.max(0, before - after)} estimate(s) rejected.`));
  }

  const [detailsOpen, setDetailsOpen] = usePersistentOpen("grid-issue-details");

  return (
    <div className="min-w-0 space-y-4 animate-fade-in">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1 text-sm font-semibold">
              {tr("Incohérences du fichier importé", "Inconsistencies in the imported file")}
              <FieldHelp text={HELP.panels.importIssues} label={tr("Aide : incohérences du fichier", "Help: file inconsistencies")} />
            </h3>
            <p className="text-xs text-muted-foreground">
              {remainingCount
                ? tr(
                    `${formatNumber(remainingCount)} ligne(s) à traiter sur ${formatNumber(clean.table.rowCount)}. Cliquez une cellule ambre pour corriger.`,
                    `${formatNumber(remainingCount)} of ${formatNumber(clean.table.rowCount)} row(s) to review. Click an amber cell to correct it.`,
                  )
                : tr("Aucune anomalie restante. Le dataset est prêt à extraire.", "No issue left. The dataset is ready to extract.")}
            </p>
          </div>
          <Badge tone={remainingCount ? "amber" : "emerald"}>
            {remainingCount ? tr(`${remainingCount} à traiter`, `${remainingCount} to review`) : tr("Prêt à extraire", "Ready to extract")}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={view === "anomalies" ? "default" : "outline"}
            tip={tr("Basculer entre la matrice complète et la liste des lignes qui ont une anomalie", "Switch between the full grid and the list of rows that have an issue")} onClick={() => switchView(view === "anomalies" ? "full" : "anomalies")}
            disabled={!remainingCount && view !== "anomalies"}
          >
            <ListFilter className="size-4" />
            {view === "anomalies" ? tr("Matrice complète", "Full grid") : tr("Afficher les anomalies", "Show issues")}
          </Button>
          <Button tip={tr("Appliquer en une fois toutes les corrections automatiques proposées (chaque changement est noté dans l'audit)", "Apply every suggested automatic fix at once (each change is recorded in the audit trail)")} onClick={treatAll} disabled={!remainingCount}>
            <Sparkles className="size-4" />
            {tr("Traiter les incohérences", "Treat inconsistencies")}
          </Button>
          <Button variant="outline" disabled={computing} tip={tr("Télécharger le tableau nettoyé au format CSV", "Download the cleaned table as CSV")} onClick={() => exportClean("csv")}>
            <Download className="size-4" />
            {tr("Extraire CSV", "Extract CSV")}
          </Button>
          <Button variant="outline" disabled={computing} tip={tr("Télécharger le tableau nettoyé au format Excel", "Download the cleaned table as Excel")} onClick={() => exportClean("xlsx")}>
            <Download className="size-4" />
            {tr("Extraire Excel", "Extract Excel")}
          </Button>
        </div>

        {(byVariable.length > 0 || anomalySummary.length > 0) && (
          <div className="flex items-center gap-2 border-t border-border pt-3">
            <p className="text-xs font-semibold text-muted-foreground">
              {tr("Détail des anomalies", "Issue details")}
              <span className="font-normal">
                {" · "}
                {tr(
                  `${byVariable.length} variable(s), ${anomalySummary.length} type(s)`,
                  `${byVariable.length} variable(s), ${anomalySummary.length} type(s)`,
                )}
              </span>
            </p>
            <CollapseToggle
              open={detailsOpen}
              onToggle={() => setDetailsOpen(!detailsOpen)}
              controls="grid-issue-details"
              name={tr("le détail des anomalies", "the issue details")}
              className="ml-auto"
            />
          </div>
        )}

        {detailsOpen && (
        <div id="grid-issue-details" className="space-y-3">
        {byVariable.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {tr("Anomalies par variable", "Issues by variable")}
            </p>
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {byVariable.map((item) => (
                <button
                  key={item.column}
                  type="button"
                  className="rounded-md border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-400"
                  {...tipProps(tr("Afficher uniquement les anomalies de cette variable", "Show only the issues for this variable"))} onClick={() => {
                    setQuery(item.column);
                    switchView("anomalies");
                  }}
                >
                  {item.column} · {item.count}
                </button>
              ))}
            </div>
          </div>
        )}

        {anomalySummary.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {tr("Types d'anomalies", "Issue types")} ({anomalySummary.length})
            </p>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              <button
                type="button"
                {...tipProps(tr("Retirer le filtre par type et afficher toutes les anomalies", "Clear the type filter and show every issue"))} onClick={() => {
                  setAnomalyType(null);
                  if (view !== "anomalies") switchView("anomalies");
                }}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-[11px] font-medium",
                  anomalyType === null
                    ? "border-cyan-500 bg-cyan-500/15 text-cyan-700 dark:text-cyan-400"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {tr("Toutes", "All")} · {remainingCount}
              </button>
              {anomalySummary.map((item) => (
                <button
                  key={item.message}
                  type="button"
                  {...tipProps(tr(`Afficher seulement : ${item.message}`, `Show only: ${item.message}`))}
                  onClick={() => {
                    setAnomalyType((current) => (current === item.message ? null : item.message));
                    if (view !== "anomalies") switchView("anomalies");
                  }}
                  className={cn(
                    "max-w-full truncate rounded-md border px-2.5 py-1 text-[11px] font-medium",
                    anomalyType === item.message
                      ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-400"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {item.message} · {item.count}
                </button>
              ))}
            </div>
            {anomalyType && (
              <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3" data-testid="anomaly-actions">
                {selectedRule && selectedRuleCount ? (
                  <>
                    <p className="text-xs">
                      {tr("Vient de la règle", "Comes from the rule")} <span className="font-semibold">« {selectedRule.name} »</span>
                      {selectedRuleCount.messages > 1
                        ? tr(
                            ` — ${formatNumber(selectedRuleCount.count)} signalement(s) au total, sur ${selectedRuleCount.messages} types (toutes les valeurs de cette règle sont traitées ensemble).`,
                            ` — ${formatNumber(selectedRuleCount.count)} flag(s) in all, across ${selectedRuleCount.messages} types (every value of this rule is handled together).`,
                          )
                        : tr(` — ${formatNumber(selectedRuleCount.count)} signalement(s).`, ` — ${formatNumber(selectedRuleCount.count)} flag(s).`)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {anomalyActions(selectedRule).map((action, index) => (
                        <Button
                          key={action}
                          type="button"
                          size="sm"
                          variant={index === 0 ? "accent" : "outline"}
                          disabled={computing}
                          tip={
                            action === "drop"
                              ? tr(
                                  "Critère d'exclusion (consentement, âge hors cible…) : les lignes sortent de la base nettoyée. Elles restent comptées et l'action reste réversible.",
                                  "Exclusion criterion (consent, age out of range…): the rows leave the cleaned dataset. They stay counted and the action can be reversed.",
                                )
                              : action === "recode_missing"
                                ? tr(
                                    "Valeur aberrante (z-score hors plage OMS…) : la valeur est vidée, l'enfant reste dans l'analyse.",
                                    "Implausible value (z-score outside the WHO range…): the value is emptied, the child stays in the analysis.",
                                  )
                                : tr("Ne garder qu'une ligne par doublon.", "Keep a single row per duplicate.")
                          }
                          onClick={() => treatRule(selectedRule, action, selectedRuleCount.count)}
                        >
                          {action === "drop"
                            ? tr(`Exclure ces lignes (${formatNumber(selectedRuleCount.count)})`, `Exclude these rows (${formatNumber(selectedRuleCount.count)})`)
                            : action === "recode_missing"
                              ? tr(`Mettre en manquant (${formatNumber(selectedRuleCount.count)})`, `Set to missing (${formatNumber(selectedRuleCount.count)})`)
                              : tr("Supprimer les doublons", "Remove duplicates")}
                        </Button>
                      ))}
                      <FieldHelp text={HELP.matrix.treatType} label={tr("Aide : traiter un type d'anomalie", "Help: handle an issue type")} />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {tr(
                        "Ou corrigez les valeurs une à une : cliquez sur une case orange dans le tableau ci-dessous.",
                        "Or fix the values one by one: click an orange cell in the table below.",
                      )}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {tr(
                      "Corrigez ces valeurs une à une : cliquez sur une case orange dans le tableau ci-dessous.",
                      "Fix these values one by one: click an orange cell in the table below.",
                    )}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        </div>
        )}
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder={tr("Filtrer par id, valeur ou texte d'anomalie...", "Filter by id, value or issue text...")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              scrollerRef.current?.scrollTo({ top: 0 });
              setScrollTop(0);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={view === "full" ? "default" : "outline"} size="sm" tip={tr("Afficher toutes les lignes et toutes les colonnes", "Show every row and every column")} onClick={() => switchView("full")}>
            <Columns3 className="size-4" />
            {tr("Matrice", "Grid")}
          </Button>
          <Button
            variant={view === "anomalies" ? "default" : "outline"}
            size="sm"
            tip={tr("Afficher une liste des anomalies à corriger, ligne par ligne", "Show a list of issues to fix, row by row")} onClick={() => switchView("anomalies")}
            disabled={!remainingCount && view !== "anomalies"}
          >
            <AlertTriangle className="size-4" />
            {tr("Vue anomalies", "Issues view")}
          </Button>
          <Button
            variant={anomaliesOnly ? "default" : "outline"}
            size="sm"
            tip={tr("Masquer les lignes sans anomalie dans la matrice", "Hide rows without issues in the grid")} onClick={() => setAnomaliesOnly((value) => !value)}
            disabled={view === "anomalies"}
          >
            {tr("Anomalies seulement", "Issues only")}
          </Button>
          <Button variant="outline" size="sm" tip={tr("Rechercher les valeurs extrêmes (très éloignées des autres) dans les colonnes numériques", "Look for extreme values (far from the others) in numeric columns")} onClick={() => onChange(scanOutliers(project))}>
            <Zap className="size-4 text-cyan-700 dark:text-cyan-400" />
            {tr("Scanner outliers", "Scan outliers")}
          </Button>
          <Button variant="outline" size="sm" disabled={computing} tip={tr("Proposer une estimation pour les cellules vides ; rien n'est appliqué tant que vous n'acceptez pas", "Suggest an estimate for empty cells; nothing is applied until you accept")} onClick={estimateMissing}>
            <Wand2 className="size-4 text-estimate" />
            {tr("Estimer les manquants", "Estimate missing values")}
          </Button>
          <Button
            variant={estimatesOnly ? "default" : "outline"}
            size="sm"
            tip={tr("Afficher uniquement les lignes qui ont une estimation en attente", "Show only rows with a pending estimate")} onClick={() => setEstimatesOnly((value) => !value)}
            disabled={!pending.length && !estimatesOnly}
          >
            {tr("Estimations seulement", "Estimates only")}
          </Button>
        </div>
      </Card>

      {pending.length > 0 && (
        <Card className="space-y-3 border-estimate/40 bg-estimate/5 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-1 text-sm font-semibold text-estimate">
                {tr("Estimations en attente", "Pending estimates")}
                <FieldHelp text={HELP.panels.pendingEstimates} label={tr("Aide : estimations en attente", "Help: pending estimates")} />
              </h3>
              <p className="text-xs text-muted-foreground">
                {tr(
                  `${formatNumber(pending.length)} valeur(s) proposée(s) sur ${formatNumber(pendingRowIds.size)} ligne(s). Les cellules teal sont des suggestions — acceptez-les pour les écrire dans les données.`,
                  `${formatNumber(pending.length)} value(s) suggested on ${formatNumber(pendingRowIds.size)} row(s). Teal cells are suggestions — accept them to write them into the data.`,
                )}
              </p>
            </div>
            <Badge tone="cyan">{tr(`${pending.length} en attente`, `${pending.length} pending`)}</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" tip={tr("Accepter toutes les estimations en attente et les écrire dans le tableau", "Accept every pending estimate and write it into the table")} onClick={() => acceptScope({ all: true })}>
              <CheckCheck className="size-4" />
              {tr("Tout accepter", "Accept all")}
            </Button>
            <Button size="sm" variant="outline" tip={tr("Refuser toutes les estimations en attente : les cellules restent vides", "Reject every pending estimate: the cells stay empty")} onClick={() => rejectScope({ all: true })}>
              <X className="size-4" />
              {tr("Tout refuser", "Reject all")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedRows.size}
              tip={tr("Accepter les estimations des lignes cochées", "Accept the estimates of the ticked rows")} onClick={() => acceptScope({ rowIds: [...selectedRows] })}
            >
              <Check className="size-4" />
              {tr("Accepter la sélection", "Accept selection")} ({selectedRows.size})
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!selectedRows.size}
              tip={tr("Refuser les estimations des lignes cochées", "Reject the estimates of the ticked rows")} onClick={() => rejectScope({ rowIds: [...selectedRows] })}
            >
              {tr("Refuser la sélection", "Reject selection")}
            </Button>
            <Button size="sm" variant="ghost" tip={tr("Cocher ou décocher toutes les lignes qui ont une estimation", "Tick or untick every row that has an estimate")} onClick={toggleSelectAllPending}>
              {filtered.some((index) => {
                const id = clean.table.ids[index];
                return pendingRowIds.has(id) && selectedRows.has(id);
              })
                ? tr("Désélectionner", "Deselect")
                : tr("Tout cocher (visibles)", "Select all (visible)")}
            </Button>
          </div>
        </Card>
      )}

      {editing && (
        <Card className="flex flex-wrap items-end gap-3 border-amber-500/40 bg-amber-500/5 p-4">
          <div className="min-w-48 flex-1">
            <p id={`${gridId}-edit`} className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              {tr("Corriger · ligne", "Correct · row")} #{editing.rowId} · {editing.column}
            </p>
            <Input
              className="mt-2"
              value={draft}
              autoFocus
              aria-labelledby={`${gridId}-edit`}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Pas pendant une saisie en composition (claviers chinois, japonais, coréen).
                if (e.key === "Enter" && !e.nativeEvent.isComposing) saveEdit();
                if (e.key === "Escape") closeEdit();
              }}
              placeholder={tr("Nouvelle valeur (laisser vide = cellule vide)", "New value (leave empty = empty cell)")}
            />
          </div>
          <Button tip={tr("Enregistrer la nouvelle valeur ; la correction est notée dans l'audit", "Save the new value; the fix is recorded in the audit trail")} onClick={saveEdit}>{tr("Enregistrer (audit)", "Save (audited)")}</Button>
          <Button variant="ghost" tip={tr("Fermer sans modifier la cellule", "Close without changing the cell")} onClick={closeEdit}>
            {tr("Annuler", "Cancel")}
          </Button>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground">
          <p>
            {view === "anomalies"
              ? tr(`${visibleColumns.length} colonnes liées · `, `${visibleColumns.length} linked columns · `)
              : `${columns.length} variables · `}
            {tr(`${formatNumber(filtered.length)} lignes`, `${formatNumber(filtered.length)} rows`)}
            {" · "}
            {tr(
              `virtualisé (${rowEnd - rowStart}/${filtered.length} visibles)`,
              `virtualised (${rowEnd - rowStart}/${filtered.length} visible)`,
            )}
            {" · "}
            {tr("glissez le bord d'une colonne pour ajuster", "drag a column edge to adjust")}
          </p>
          {hasWidthOverrides && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              tip={tr("Revenir aux largeurs de colonnes automatiques", "Go back to automatic column widths")} onClick={() => setWidthOverrides({})}
            >
              {tr("Réinitialiser les largeurs", "Reset widths")}
            </Button>
          )}
        </div>

        {/* Zone focusable (guide « responsive-table ») : défilement au clavier, même
            sur les lignes sans bouton. */}
        <div
          ref={scrollerRef}
          role="region"
          tabIndex={0}
          aria-label={tr("Données du projet", "Project data")}
          className={cn(
            "relative max-h-[min(70vh,720px)] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            resizingCol && "select-none",
          )}
          onScroll={handleScroll}
        >
          {/* Lignes et colonnes affichées par fenêtre : aria-rowcount / aria-colcount
              donnent la taille réelle, aria-rowindex / aria-colindex la position. */}
          <div
            role="table"
            aria-label={tr("Lignes du jeu de données", "Dataset rows")}
            aria-rowcount={filtered.length + 1}
            aria-colcount={visibleColumns.length + 2}
            className="relative"
            style={{
              width: stickyW + colOffsets.total,
              height: Math.max(filtered.length * ROW_H + ROW_H, viewport.h),
            }}
          >
            <div role="row" aria-rowindex={1} className="sticky top-0 z-30 flex h-8.5 border-b border-border bg-background text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <div
                role="columnheader"
                aria-colindex={1}
                className="sticky left-0 z-40 flex items-center border-r border-border bg-background px-2"
                style={{ width: idColW }}
              >
                <span className="truncate">#</span>
                <ColumnResizeHandle
                  label={tr("Redimensionner la colonne #", "Resize column #")}
                  active={resizingCol === STICKY_ID_KEY}
                  onResizeStart={(event) => startColumnResize(STICKY_ID_KEY, event)}
                  onReset={() => resetColumnWidth(STICKY_ID_KEY)}
                  onNudge={(delta) => nudgeColumnWidth(STICKY_ID_KEY, delta)}
                />
              </div>
              <div
                role="columnheader"
                aria-colindex={2}
                className="sticky z-40 flex items-center border-r border-border bg-background px-2"
                style={{ left: idColW, width: anomaliesColW }}
              >
                <span className="truncate">{tr("Anomalies", "Issues")}</span>
                <ColumnResizeHandle
                  label={tr("Redimensionner la colonne Anomalies", "Resize the Issues column")}
                  active={resizingCol === STICKY_ANOMALIES_KEY}
                  onResizeStart={(event) => startColumnResize(STICKY_ANOMALIES_KEY, event)}
                  onReset={() => resetColumnWidth(STICKY_ANOMALIES_KEY)}
                  onNudge={(delta) => nudgeColumnWidth(STICKY_ANOMALIES_KEY, delta)}
                />
              </div>
              <div className="relative flex-1">
                <div className="absolute top-0 flex h-full" style={{ left: windowOffsetX }}>
                  {windowColumns.map((column, columnIndex) => (
                    <div
                      key={column}
                      role="columnheader"
                      aria-colindex={colStart + columnIndex + 3}
                      className="relative flex h-full items-center border-r border-border/60 px-2 font-mono"
                      style={{ width: columnWidths[column], minWidth: columnWidths[column] }}
                    >
                      <TruncatedText text={column} className="pr-1" />
                      <ColumnResizeHandle
                        label={tr(`Redimensionner la colonne ${column}`, `Resize column ${column}`)}
                        active={resizingCol === column}
                        onResizeStart={(event) => startColumnResize(column, event)}
                        onReset={() => resetColumnWidth(column)}
                        onNudge={(delta) => nudgeColumnWidth(column, delta)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {pageRows.map((row, index) => {
              const top = (rowStart + index) * ROW_H + ROW_H;
              const open = expandedRow === row._id;
              const hasEstimate = pendingRowIds.has(row._id);
              const selected = selectedRows.has(row._id);
              return (
                <div
                  key={row._id}
                  role="row"
                  aria-rowindex={rowStart + index + 2}
                  className={cn(
                    "absolute left-0 flex border-b border-border/50",
                    row._anomalies.length > 0 && "bg-amber-500/5",
                    hasEstimate && "bg-estimate/5",
                    selected && "bg-estimate/10",
                  )}
                  style={{ top, height: ROW_H, width: stickyW + colOffsets.total }}
                >
                  <div
                    role="rowheader"
                    aria-colindex={1}
                    className="sticky left-0 z-20 flex items-center gap-1.5 border-r border-border/60 bg-card px-1.5 font-mono text-[11px] text-muted-foreground"
                    style={{ width: idColW }}
                  >
                    {hasEstimate ? (
                      <input
                        type="checkbox"
                        className="size-3.5 accent-estimate"
                        checked={selected}
                        aria-label={tr(`Sélectionner la ligne ${row._id}`, `Select row ${row._id}`)}
                        onChange={() => toggleRowSelected(row._id)}
                      />
                    ) : (
                      <span className="inline-block size-3.5" />
                    )}
                    <span className="truncate">{row._id}</span>
                  </div>
                  <div
                    role="cell"
                    aria-colindex={2}
                    className="sticky z-20 flex items-center border-r border-border/60 bg-card px-2"
                    style={{ left: idColW, width: anomaliesColW }}
                  >
                    {hasEstimate ? (
                      <div className="flex min-w-0 flex-col gap-0.5">
                        {/* Écart de 8 px : cibles de 18 px dont les cercles de 24 px ne se
                            chevauchent pas (WCAG 2.5.8), la ligne ne fait que 34 px de haut. */}
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            aria-label={tr(`Accepter les estimations de la ligne ${row._id}`, `Accept the estimates of row ${row._id}`)}
                            data-tip={tr("Accepter les estimations de cette ligne", "Accept this row's estimates")}
                            className="rounded border border-estimate/40 p-0.5 text-estimate hover:bg-estimate/10"
                            onClick={() => acceptScope({ rowIds: [row._id] })}
                          >
                            <Check className="size-3" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={tr(`Refuser les estimations de la ligne ${row._id}`, `Reject the estimates of row ${row._id}`)}
                            data-tip={tr("Refuser les estimations de cette ligne", "Reject this row's estimates")}
                            className="rounded border border-border p-0.5 text-muted-foreground hover:bg-muted"
                            onClick={() => rejectScope({ rowIds: [row._id] })}
                          >
                            <X className="size-3" aria-hidden />
                          </button>
                          <span className="truncate text-[10px] font-semibold text-estimate">
                            {tr("Estim.", "Est.")} · {pendingCountByRow.get(row._id) ?? 0}
                          </span>
                        </div>
                        {row._anomalies.length > 0 && (
                          <span className="truncate text-[9px] text-amber-700 dark:text-amber-400" {...tipProps(row._anomalies.join(" · "))}>
                            +{row._anomalies.length} {tr("anomalie(s)", "issue(s)")}
                          </span>
                        )}
                      </div>
                    ) : row._anomalies.length ? (
                      <button
                        type="button"
                        className="flex min-w-0 flex-col text-left"
                        {...tipProps(tr("Afficher ou masquer le détail des anomalies de cette ligne", "Show or hide the details of this row's issues"))} onClick={() =>
                          setExpandedRow((current) => (current === row._id ? null : row._id))
                        }
                      >
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="size-3 shrink-0" />
                          {row._anomalies.length}
                        </span>
                        <span
                          className={cn(
                            "text-[10px] text-amber-700/90 dark:text-amber-400/90",
                            open ? "whitespace-normal" : "truncate",
                          )}
                        >
                          {open ? row._anomalies.join(" · ") : row._anomalies[0]}
                        </span>
                      </button>
                    ) : (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400">
                        <Check className="size-3" /> OK
                      </span>
                    )}
                  </div>
                  <div className="relative flex-1">
                    <div className="absolute top-0 flex h-full" style={{ left: windowOffsetX }}>
                      {windowColumns.map((column, columnIndex) => {
                        const estimate = pendingByCell.get(`${row._id}:${column}`);
                        const text = estimate ? estimate.value : formatCell(row[column]);
                        const alert = !estimate && isAlertCell(row, column);
                        const isEdit =
                          editing?.rowId === row._id && editing.column === column;
                        return (
                          <div
                            key={column}
                            role="cell"
                            aria-colindex={colStart + columnIndex + 3}
                            title={
                              estimate
                                ? tr(
                                    `${text} — estimation (${sourceLabel(estimate.source)}) · accepter/refuser la ligne`,
                                    `${text} — estimate (${sourceLabel(estimate.source)}) · accept/reject the row`,
                                  )
                                : alert
                                  ? tr(`${text} — cliquer pour corriger`, `${text} — click to correct`)
                                  : text
                            }
                            style={{ width: columnWidths[column], minWidth: columnWidths[column] }}
                            className={cn(
                              "flex h-full items-center truncate border-r border-border/40 px-2 text-[11px] whitespace-nowrap",
                              estimate && "bg-estimate/15 font-semibold text-estimate",
                              alert && "bg-amber-500/10 font-semibold text-amber-700 dark:text-amber-400",
                              isEdit && "ring-1 ring-cyan-500",
                            )}
                          >
                            {estimate ? (
                              <span className="truncate italic">
                                {text}
                                <span className="sr-only">
                                  {tr(` (estimation : ${sourceLabel(estimate.source)}, à accepter ou refuser)`, ` (estimate: ${sourceLabel(estimate.source)}, to accept or reject)`)}
                                </span>
                              </span>
                            ) : alert ? (
                              <button
                                type="button"
                                className="flex min-w-0 items-center gap-1"
                                {...tipProps(tr("Cliquer pour corriger cette valeur", "Click to fix this value"))} onClick={() => startEdit(row, column)}
                              >
                                <Pencil className="size-3 shrink-0 opacity-70" />
                                <span className="truncate">{text}</span>
                              </button>
                            ) : (
                              <span className="truncate">{text}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}

            {!filtered.length && (
              <p className="absolute left-1/2 top-24 -translate-x-1/2 text-sm text-muted-foreground">
                {tr("Aucune ligne à afficher.", "No rows to show.")}
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function ColumnResizeHandle({
  label,
  active,
  onResizeStart,
  onReset,
  onNudge,
}: {
  label: string;
  active: boolean;
  onResizeStart: (event: ReactPointerEvent<HTMLElement>) => void;
  onReset: () => void;
  onNudge: (delta: number) => void;
}) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      {...tipProps(tr("Glisser pour redimensionner · double-clic pour réinitialiser", "Drag to resize · double-click to reset"))}
      tabIndex={0}
      className={cn(
        "absolute right-0 top-0 z-20 h-full w-2 -translate-x-1/2 cursor-col-resize touch-none",
        "after:absolute after:inset-y-1 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-border/80",
        "hover:after:bg-cyan-500 focus-visible:outline-none focus-visible:after:bg-cyan-500",
        active && "after:bg-cyan-500",
      )}
      onPointerDown={onResizeStart}
      onDoubleClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onReset();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          onNudge(-8);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          onNudge(8);
        } else if (event.key === "Home" || event.key === "Delete" || event.key === "Backspace") {
          event.preventDefault();
          onReset();
        }
      }}
    />
  );
}

function clampWidth(value: number) {
  return Math.min(USER_MAX_COL_PX, Math.max(USER_MIN_COL_PX, Math.round(value)));
}

function estimateColumnWidths(columns: string[], rows: DataRow[]) {
  const sample = rows.slice(0, 60);
  const widths: Record<string, number> = {};
  for (const column of columns) {
    let maxChars = column.length;
    for (const row of sample) {
      const len = formatCell(row[column]).length;
      if (len > maxChars) maxChars = len;
    }
    widths[column] = Math.min(MAX_COL_PX, Math.max(MIN_COL_PX, Math.round(maxChars * 7.2 + 28)));
  }
  return widths;
}

function formatCell(value: DataRow[string]) {
  if (Array.isArray(value)) return value.join(", ");
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  return String(value);
}

function isAlertCell(row: DataRow, column: string) {
  return (
    row._anomalies.some((item) => item.includes(column)) ||
    row._flags.some((flag) => flag.endsWith(`:${column}`) && row._anomalies.length > 0)
  );
}

function sourceLabel(source: CellImputation["source"]) {
  switch (source) {
    case "formula":
      return tr("formule", "formula");
    case "group_mode":
      return tr("mode du groupe", "group mode");
    case "group_median":
      return tr("médiane du groupe", "group median");
    case "global":
      return tr("référence globale", "overall reference");
    default:
      return source;
  }
}
