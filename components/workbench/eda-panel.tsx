"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Globe } from "lucide-react";
import { Badge, Card } from "@/components/ui/card";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { completeness, crosstab, describeNumeric, frequencyTable, histogramBins } from "@/lib/engine/stats";
import { HELP } from "@/lib/help/copy";
import { formatNumber } from "@/lib/utils";
import type { Project, WorkbenchTab } from "@/types";
import { tr } from "@/lib/i18n";
import { tipProps } from "@/components/ui/action-tip";
import { TruncatedText } from "@/components/ui/truncated-text";

export function EdaPanel({
  project,
  onOpenTab,
}: {
  project: Project;
  onOpenTab: (tab: WorkbenchTab) => void;
}) {
  const numericVars = project.codebook.filter((variable) => variable.type === "numeric");
  const factorVars = project.codebook.filter(
    (variable) => variable.type === "categorical" || variable.type === "binary",
  );
  const [numeric, setNumeric] = useState(numericVars[0]?.name ?? "");
  const [rowVar, setRowVar] = useState(factorVars[0]?.name ?? "");
  const [colVar, setColVar] = useState(factorVars[1]?.name ?? factorVars[0]?.name ?? "");

  const hist = useMemo(() => histogramBins(project.clean.table, numeric), [project.clean.table, numeric]);
  const desc = useMemo(() => (numeric ? describeNumeric(project.clean.table, numeric) : null), [project.clean.table, numeric]);
  const freqs = useMemo(() => (rowVar ? frequencyTable(project.clean.table, rowVar) : []), [project.clean.table, rowVar]);
  const table = useMemo(
    () => (rowVar && colVar ? crosstab(project.clean.table, rowVar, colVar) : null),
    [project.clean.table, rowVar, colVar],
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-1 flex items-center gap-2">
            <BarChart3 className="size-5 shrink-0 text-cyan-500" aria-hidden />
            <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.completeness}>
              {tr("Matrice de complétude des variables", "Variable completeness matrix")}
            </HeadingWithHelp>
          </div>
          <p className="mb-4 text-xs text-muted-foreground">{HELP.eda.completeness}</p>
          <div className="space-y-4">
            {project.codebook.map((variable) => {
              const pct = completeness(project.clean.table, variable);
              return (
                <div key={variable.name} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <TruncatedText
                      text={`${variable.name} (${variable.label})`}
                      className="font-mono font-semibold"
                    >
                      {variable.name}{" "}
                      <span className="font-sans font-normal text-muted-foreground">({variable.label})</span>
                    </TruncatedText>
                    <span
                      className={`shrink-0 whitespace-nowrap font-mono font-bold ${pct < 80 ? "text-amber-500" : "text-emerald-500"}`}
                    >
                      {tr(`${pct} % complétude`, `${pct}% complete`)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full ${pct < 80 ? "bg-amber-500" : "bg-cyan-500"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        <Card className="flex flex-col justify-between p-6">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <Globe className="size-5 shrink-0 text-indigo-400" aria-hidden />
              <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.sources}>
                {tr("Sources d'importation", "Import sources")}
              </HeadingWithHelp>
            </div>
            <p className="mb-4 text-xs text-muted-foreground">{HELP.eda.sources}</p>
            <p className="mb-4 text-xs text-muted-foreground">
              {tr("Fichier actuel", "Current file")} : {project.dataset.originalFilename || project.dataset.name} ({project.dataset.source})
            </p>
            <div className="space-y-2">
              {["KoboToolbox Server API", "ODK Central", "REDCap", "CSV / XLSX / Stata"].map((src) => (
                <div
                  key={src}
                  className="flex items-center justify-between rounded-xl border border-border bg-background p-3 text-xs"
                >
                  <span>{src}</span>
                  <Badge tone="emerald">{tr("Prêt", "Ready")}</Badge>
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            {...tipProps(tr("Ouvrir la matrice pour parcourir et corriger les données ligne par ligne", "Open the grid to browse and fix the data row by row"))} onClick={() => onOpenTab("data")}
            className="mt-6 min-h-11 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-bold text-slate-950"
          >
            {tr("Explorer les données brutes", "Explore the raw data")}
          </button>
          <button
            type="button"
            {...tipProps(tr("Ouvrir le rédacteur pour composer un rapport avec tableaux et graphiques", "Open the writer to build a report with tables and charts"))} onClick={() => onOpenTab("report")}
            className="mt-2 min-h-11 rounded-xl border border-border text-xs font-bold"
          >
            {tr("Rédiger un rapport illustré", "Write an illustrated report")}
          </button>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.numeric}>
                {tr("Distribution numérique", "Numeric distribution")}
              </HeadingWithHelp>
              <p className="mt-1 text-xs text-muted-foreground">{HELP.eda.numeric}</p>
            </div>
            <select
              className="h-9 rounded-xl border border-input bg-background px-2 text-xs"
              value={numeric}
              onChange={(e) => setNumeric(e.target.value)}
              aria-label={tr("Variable numérique", "Numeric variable")}
            >
              {numericVars.map((variable) => (
                <option key={variable.name} value={variable.name}>
                  {variable.name}
                </option>
              ))}
            </select>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hist}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#06b6d4" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {desc && (
            <div className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">
              <Stat label={tr("Moyenne", "Mean")} value={formatNumber(desc.mean ?? NaN)} />
              <Stat label={tr("Médiane", "Median")} value={formatNumber(desc.median ?? NaN)} />
              <Stat label={tr("Écart-type", "Std. dev.")} value={formatNumber(desc.sd ?? NaN)} />
              <Stat
                label={tr("Boîte (Q1 · Q3)", "Box (Q1 · Q3)")}
                value={`${formatNumber(desc.q1 ?? NaN)} · ${formatNumber(desc.q3 ?? NaN)}`}
              />
            </div>
          )}
        </Card>
        <Card className="p-6">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.frequencies}>
                {tr("Fréquences catégorielles", "Category frequencies")}
              </HeadingWithHelp>
              <p className="mt-1 text-xs text-muted-foreground">{HELP.eda.frequencies}</p>
            </div>
            <select
              className="h-9 rounded-xl border border-input bg-background px-2 text-xs"
              value={rowVar}
              onChange={(e) => setRowVar(e.target.value)}
              aria-label={tr("Variable catégorielle", "Categorical variable")}
            >
              {factorVars.map((variable) => (
                <option key={variable.name} value={variable.name}>
                  {variable.name}
                </option>
              ))}
            </select>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={freqs} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="label" width={90} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#6366f1" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {table && (
        <Card className="overflow-x-auto p-6">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.crosstab}>
                {tr("Tableau croisé dynamique", "Pivot table")}
              </HeadingWithHelp>
              <p className="mt-1 text-xs text-muted-foreground">{HELP.eda.crosstab}</p>
            </div>
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <select
                className="h-9 rounded-xl border border-input bg-background px-2 text-xs"
                value={rowVar}
                onChange={(e) => setRowVar(e.target.value)}
                aria-label={tr("Variable en lignes", "Row variable")}
              >
                {factorVars.map((variable) => (
                  <option key={variable.name} value={variable.name}>
                    {tr("Lignes", "Rows")} : {variable.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-xl border border-input bg-background px-2 text-xs"
                value={colVar}
                onChange={(e) => setColVar(e.target.value)}
                aria-label={tr("Variable en colonnes", "Column variable")}
              >
                {factorVars.map((variable) => (
                  <option key={variable.name} value={variable.name}>
                    {tr("Colonnes", "Columns")} : {variable.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="p-2">{rowVar} \ {colVar}</th>
                {table.columns.map((col) => (
                  <th key={col} className="p-2 font-mono">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.data.map((row) => (
                <tr key={String(row.row)} className="border-t border-border">
                  <td className="p-2 font-semibold">{row.row}</td>
                  {table.columns.map((col) => (
                    <td key={col} className="p-2 font-mono">
                      {row[col]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/60 p-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="font-mono font-bold">{value}</p>
    </div>
  );
}
