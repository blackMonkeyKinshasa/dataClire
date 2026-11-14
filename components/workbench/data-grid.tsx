"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Columns3,
  Download,
  ListFilter,
  Pencil,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadDataset } from "@/lib/engine/dataset-export";
import {
  anomalyCountsByVariable,
  applyRecommendedTreatments,
  correctCellValue,
  scanOutliers,
} from "@/lib/store/app-store";
import { cn } from "@/lib/utils";
import type { DataRow, Project } from "@/types";

const ROW_H = 34;
const MIN_COL_PX = 96;
const MAX_COL_PX = 280;
const ANOMALIES_COL_PX = 280;
const ID_COL_PX = 64;
const STICKY_W = ID_COL_PX + ANOMALIES_COL_PX;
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
  const scrollerRef = useRef<HTMLDivElement>(null);
  const columns = project.codebook.map((variable) => variable.name);
  const remaining = project.rows.filter((row) => row._anomalies.length > 0);
  const byVariable = useMemo(() => anomalyCountsByVariable(project).slice(0, 12), [project]);

  const anomalySummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of project.rows) {
      for (const message of row._anomalies) {
        counts.set(message, (counts.get(message) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([message, count]) => ({ message, count }))
      .sort((a, b) => b.count - a.count);
  }, [project.rows]);

  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    const onlyAnomalies = anomaliesOnly || view === "anomalies";
    return project.rows.filter((row) => {
      if (onlyAnomalies && row._anomalies.length === 0) return false;
      if (anomalyType && !row._anomalies.includes(anomalyType)) return false;
      if (!needle) return true;
      const inCells = columns.some((column) =>
        String(row[column] ?? "")
          .toLowerCase()
          .includes(needle),
      );
      const inAnomalies = row._anomalies.some((item) => item.toLowerCase().includes(needle));
      return inCells || inAnomalies || String(row._id).includes(needle);
    });
  }, [project.rows, columns, query, anomaliesOnly, view, anomalyType]);

  const visibleColumns = useMemo(() => {
    if (view !== "anomalies") return columns;
    const flagged = new Set<string>();
    for (const row of filtered) {
      for (const column of columns) {
        if (isAlertCell(row, column)) flagged.add(column);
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
  }, [view, columns, filtered]);

  const columnWidths = useMemo(
    () => estimateColumnWidths(visibleColumns, filtered),
    [visibleColumns, filtered],
  );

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
    return () => observer.disconnect();
  }, []);

  const rowStart = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const rowEnd = Math.min(
    filtered.length,
    Math.ceil((scrollTop + viewport.h) / ROW_H) + OVERSCAN,
  );
  const pageRows = filtered.slice(rowStart, rowEnd);

  const dataViewportLeft = Math.max(0, scrollLeft);
  const dataViewportRight = scrollLeft + Math.max(0, viewport.w - STICKY_W);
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
    toast.success("Traitements recommandés appliqués.");
  }

  function exportClean(format: "csv" | "xlsx") {
    const remainingNow = project.rows.filter((row) => row._anomalies.length > 0).length;
    const mode = remainingNow ? "treated" : "compliant";
    const result = downloadDataset(project, mode, format);
    toast.success(`${result.filename} téléchargé (${result.rows} lignes).`);
  }

  function startEdit(row: DataRow, column: string) {
    setEditing({ rowId: row._id, column });
    setDraft(formatCell(row[column]) === "NA" ? "" : formatCell(row[column]));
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
    toast.success(`Ligne #${editing.rowId} · ${editing.column} corrigée (audit).`);
    setEditing(null);
  }

  return (
    <div className="min-w-0 space-y-4 animate-fade-in">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">Incohérences du fichier importé</h3>
            <p className="text-xs text-muted-foreground">
              {remaining.length
                ? `${remaining.length.toLocaleString("fr-FR")} ligne(s) à traiter sur ${project.rows.length.toLocaleString("fr-FR")}. Cliquez une cellule ambre pour corriger.`
                : "Aucune anomalie restante. Le dataset est prêt à extraire."}
            </p>
          </div>
          <Badge tone={remaining.length ? "amber" : "emerald"}>
            {remaining.length ? `${remaining.length} à traiter` : "Prêt à extraire"}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={view === "anomalies" ? "default" : "outline"}
            onClick={() => switchView(view === "anomalies" ? "full" : "anomalies")}
            disabled={!remaining.length && view !== "anomalies"}
          >
            <ListFilter className="size-4" />
            {view === "anomalies" ? "Matrice complète" : "Afficher les anomalies"}
          </Button>
          <Button onClick={treatAll} disabled={!remaining.length}>
            <Sparkles className="size-4" />
            Traiter les incohérences
          </Button>
          <Button variant="outline" onClick={() => exportClean("csv")}>
            <Download className="size-4" />
            Extraire CSV
          </Button>
          <Button variant="outline" onClick={() => exportClean("xlsx")}>
            <Download className="size-4" />
            Extraire Excel
          </Button>
        </div>

        {byVariable.length > 0 && (
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Anomalies par variable
            </p>
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {byVariable.map((item) => (
                <button
                  key={item.column}
                  type="button"
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-amber-500/50 hover:text-amber-500"
                  onClick={() => {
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
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Types d&apos;anomalies ({anomalySummary.length})
            </p>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  setAnomalyType(null);
                  if (view !== "anomalies") switchView("anomalies");
                }}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium",
                  anomalyType === null
                    ? "border-cyan-500 bg-cyan-500/15 text-cyan-500"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                Toutes · {remaining.length}
              </button>
              {anomalySummary.map((item) => (
                <button
                  key={item.message}
                  type="button"
                  title={item.message}
                  onClick={() => {
                    setAnomalyType((current) => (current === item.message ? null : item.message));
                    if (view !== "anomalies") switchView("anomalies");
                  }}
                  className={cn(
                    "max-w-full truncate rounded-full border px-2.5 py-1 text-[11px] font-medium",
                    anomalyType === item.message
                      ? "border-amber-500 bg-amber-500/15 text-amber-500"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {item.message} · {item.count}
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Filtrer par id, valeur ou texte d'anomalie..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              scrollerRef.current?.scrollTo({ top: 0 });
              setScrollTop(0);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={view === "full" ? "default" : "outline"} size="sm" onClick={() => switchView("full")}>
            <Columns3 className="size-4" />
            Matrice
          </Button>
          <Button
            variant={view === "anomalies" ? "default" : "outline"}
            size="sm"
            onClick={() => switchView("anomalies")}
            disabled={!remaining.length && view !== "anomalies"}
          >
            <AlertTriangle className="size-4" />
            Vue anomalies
          </Button>
          <Button
            variant={anomaliesOnly ? "default" : "outline"}
            size="sm"
            onClick={() => setAnomaliesOnly((value) => !value)}
            disabled={view === "anomalies"}
          >
            Anomalies seulement
          </Button>
          <Button variant="outline" size="sm" onClick={() => onChange(scanOutliers(project))}>
            <Zap className="size-4 text-cyan-500" />
            Scanner outliers
          </Button>
        </div>
      </Card>

      {editing && (
        <Card className="flex flex-wrap items-end gap-3 border-amber-500/40 bg-amber-500/5 p-4">
          <div className="min-w-[12rem] flex-1">
            <p className="text-xs font-bold text-amber-500">
              Corriger · ligne #{editing.rowId} · {editing.column}
            </p>
            <Input
              className="mt-2"
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveEdit();
                if (e.key === "Escape") setEditing(null);
              }}
              placeholder="Nouvelle valeur (vide = NA)"
            />
          </div>
          <Button onClick={saveEdit}>Enregistrer (audit)</Button>
          <Button variant="ghost" onClick={() => setEditing(null)}>
            Annuler
          </Button>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground">
          <p>
            {view === "anomalies"
              ? `${visibleColumns.length} colonnes liées · `
              : `${columns.length} variables · `}
            {filtered.length.toLocaleString("fr-FR")} lignes
            {" · "}
            virtualisé ({rowEnd - rowStart}/{filtered.length} visibles)
          </p>
        </div>

        <div
          ref={scrollerRef}
          className="relative max-h-[min(70vh,720px)] overflow-auto"
          onScroll={(e) => {
            const target = e.currentTarget;
            setScrollTop(target.scrollTop);
            setScrollLeft(target.scrollLeft);
          }}
        >
          <div
            className="relative"
            style={{
              width: STICKY_W + colOffsets.total,
              height: Math.max(filtered.length * ROW_H + ROW_H, viewport.h),
            }}
          >
            <div className="sticky top-0 z-30 flex h-[34px] border-b border-border bg-background text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              <div
                className="sticky left-0 z-40 flex items-center border-r border-border bg-background px-2"
                style={{ width: ID_COL_PX }}
              >
                #
              </div>
              <div
                className="sticky z-40 flex items-center border-r border-border bg-background px-2"
                style={{ left: ID_COL_PX, width: ANOMALIES_COL_PX }}
              >
                Anomalies
              </div>
              <div className="relative flex-1">
                <div className="absolute top-0 flex h-full" style={{ left: windowOffsetX }}>
                  {windowColumns.map((column) => (
                    <div
                      key={column}
                      title={column}
                      className="flex h-full items-center truncate border-r border-border/60 px-2 font-mono"
                      style={{ width: columnWidths[column], minWidth: columnWidths[column] }}
                    >
                      {column}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {pageRows.map((row, index) => {
              const top = (rowStart + index) * ROW_H + ROW_H;
              const open = expandedRow === row._id;
              return (
                <div
                  key={row._id}
                  className={cn(
                    "absolute left-0 flex border-b border-border/50",
                    row._anomalies.length > 0 && "bg-amber-500/5",
                  )}
                  style={{ top, height: ROW_H, width: STICKY_W + colOffsets.total }}
                >
                  <div
                    className="sticky left-0 z-20 flex items-center border-r border-border/60 bg-card px-2 font-mono text-[11px] text-muted-foreground"
                    style={{ width: ID_COL_PX }}
                  >
                    {row._id}
                  </div>
                  <div
                    className="sticky z-20 flex items-center border-r border-border/60 bg-card px-2"
                    style={{ left: ID_COL_PX, width: ANOMALIES_COL_PX }}
                  >
                    {row._anomalies.length ? (
                      <button
                        type="button"
                        className="flex min-w-0 flex-col text-left"
                        onClick={() =>
                          setExpandedRow((current) => (current === row._id ? null : row._id))
                        }
                      >
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-500">
                          <AlertTriangle className="size-3 shrink-0" />
                          {row._anomalies.length}
                        </span>
                        <span
                          className={cn(
                            "text-[10px] text-amber-500/90",
                            open ? "whitespace-normal" : "truncate",
                          )}
                          title={row._anomalies.join(" · ")}
                        >
                          {open ? row._anomalies.join(" · ") : row._anomalies[0]}
                        </span>
                      </button>
                    ) : (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-500">
                        <Check className="size-3" /> OK
                      </span>
                    )}
                  </div>
                  <div className="relative flex-1">
                    <div className="absolute top-0 flex h-full" style={{ left: windowOffsetX }}>
                      {windowColumns.map((column) => {
                        const text = formatCell(row[column]);
                        const alert = isAlertCell(row, column);
                        const isEdit =
                          editing?.rowId === row._id && editing.column === column;
                        return (
                          <div
                            key={column}
                            title={alert ? `${text} — cliquer pour corriger` : text}
                            style={{ width: columnWidths[column], minWidth: columnWidths[column] }}
                            className={cn(
                              "flex h-full items-center truncate border-r border-border/40 px-2 text-[11px] whitespace-nowrap",
                              alert && "bg-amber-500/10 font-bold text-amber-500",
                              isEdit && "ring-1 ring-cyan-500",
                            )}
                          >
                            {alert ? (
                              <button
                                type="button"
                                className="flex min-w-0 items-center gap-1"
                                onClick={() => startEdit(row, column)}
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
                Aucune ligne à afficher.
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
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
  if (value === null || value === undefined || value === "") return "NA";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  return String(value);
}

function isAlertCell(row: DataRow, column: string) {
  return (
    row._anomalies.some((item) => item.includes(column)) ||
    row._flags.some((flag) => flag.endsWith(`:${column}`) && row._anomalies.length > 0)
  );
}
