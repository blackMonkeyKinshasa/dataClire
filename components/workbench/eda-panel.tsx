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
import { BarChart3, ChevronDown } from "lucide-react";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { HeadingWithHelp } from "@/components/ui/field-help";
import { completeness, crosstab, describeNumeric, frequencyTable, histogramBins } from "@/lib/engine/stats";
import { HELP } from "@/lib/help/copy";
import { formatNumber } from "@/lib/utils";
import type { Project } from "@/types";
import { tr } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { TruncatedText } from "@/components/ui/truncated-text";

export function EdaPanel({ project }: { project: Project }) {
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
    <div className="space-y-4 animate-fade-in">
      <CompletenessMatrix project={project} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <CollapsibleCard
          storageKey="eda-numeric"
          name={tr("la distribution", "the distribution")}
          className="p-6"
          title={
            <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.numeric}>
              {tr("Distribution numérique", "Numeric distribution")}
            </HeadingWithHelp>
          }
        >
          <div className="flex flex-wrap items-start gap-3">
            {numericVars.length === 0 ? (
              <p className="w-full rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
                {tr(
                  "Aucune colonne de nombres dans ce fichier. Si une colonne devrait en être une (poids, taille…), changez son type dans l'onglet Dictionnaire.",
                  "No numeric column in this file. If a column should be one (weight, height…), change its type in the Codebook tab.",
                )}
              </p>
            ) : (
              <select
                className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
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
            )}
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
        </CollapsibleCard>
        <CollapsibleCard
          storageKey="eda-frequencies"
          name={tr("les fréquences", "the frequencies")}
          className="p-6"
          title={
            <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.frequencies}>
              {tr("Fréquences catégorielles", "Category frequencies")}
            </HeadingWithHelp>
          }
        >
          <div className="flex flex-wrap items-start gap-3">
            <select
              className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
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
        </CollapsibleCard>
      </div>

      {table && (
        <CollapsibleCard
          storageKey="eda-crosstab"
          name={tr("le tableau croisé", "the pivot table")}
          className="p-6 overflow-x-auto"
          title={
            <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.crosstab}>
              {tr("Tableau croisé dynamique", "Pivot table")}
            </HeadingWithHelp>
          }
        >
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <select
                className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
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
                className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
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
        </CollapsibleCard>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/60 p-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/** Variables montrées au départ ; les autres s'affichent à la demande. */
const PREVIEW_COUNT = 8;

/**
 * Matrice de complétude, repliable (choix gardé dans ce navigateur) et limitée
 * aux premières variables au démarrage.
 */
function CompletenessMatrix({ project }: { project: Project }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(
    () => project.codebook.map((variable) => ({ variable, pct: completeness(project.clean.table, variable) })),
    [project.codebook, project.clean.table],
  );
  const low = rows.filter((row) => row.pct < 80).length;
  const shown = all ? rows : rows.slice(0, PREVIEW_COUNT);
  const hidden = rows.length - shown.length;

  return (
    <CollapsibleCard
      storageKey="eda-completeness"
      name={tr("la matrice", "the matrix")}
      className="p-6"
      title={
        <span className="flex items-center gap-2">
          <BarChart3 className="size-5 shrink-0 text-cyan-500" aria-hidden />
          <HeadingWithHelp as="h3" className="text-sm" help={HELP.eda.completeness}>
            {tr("Matrice de complétude des variables", "Variable completeness matrix")}
          </HeadingWithHelp>
        </span>
      }
      summary={
        <>
          {tr(`${rows.length} variables`, `${rows.length} variables`)}
          {low > 0 && (
            <span className="font-semibold text-amber-600 dark:text-amber-400">
              {" · "}
              {tr(`${low} remplie(s) à moins de 80 %`, `${low} filled below 80%`)}
            </span>
          )}
        </>
      }
    >
      <div id="completeness-list" className="grid gap-x-8 gap-y-4 md:grid-cols-2">
        {shown.map(({ variable, pct }) => (
          <div key={variable.name} className="min-w-0 space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <TruncatedText text={`${variable.name} (${variable.label})`} className="font-mono font-semibold">
                {variable.name}{" "}
                <span className="font-sans font-normal text-muted-foreground">({variable.label})</span>
              </TruncatedText>
              <span
                className={`shrink-0 whitespace-nowrap tabular-nums ${pct < 80 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}
              >
                {tr(`${pct} % complétude`, `${pct}% complete`)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className={`h-full ${pct < 80 ? "bg-amber-500" : "bg-cyan-600 dark:bg-cyan-400"}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        ))}
      </div>
      {rows.length > PREVIEW_COUNT && (
        <Button variant="ghost" size="sm" onClick={() => setAll((value) => !value)}>
          <ChevronDown className={`size-4 transition-transform ${all ? "rotate-180" : ""}`} aria-hidden />
          {all
            ? tr("Afficher moins", "Show less")
            : tr(`Afficher les ${hidden} autres variables`, `Show the ${hidden} other variables`)}
        </Button>
      )}
    </CollapsibleCard>
  );
}
