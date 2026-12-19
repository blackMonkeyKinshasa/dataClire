"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { completeness, crosstab, frequencyTable, histogramBins } from "@/lib/engine/stats";
import { roleLabel, summarizeGroups } from "@/lib/engine/report-doc";
import { formatNumber } from "@/lib/utils";
import type { Project, ReportBlock } from "@/types";
import { kpiRows } from "@/lib/engine/report-kpis";
import { tipProps } from "@/components/ui/action-tip";
import { tr } from "@/lib/i18n";
import { RULE_ACTION_LABEL } from "@/components/workbench/rules/shared";
import { TruncatedText } from "@/components/ui/truncated-text";
import { Lightbulb } from "lucide-react";
import { blockInsights, insightsHeading } from "@/lib/engine/report-insights";
import { basicChartIssues, completenessVariables, isAdvancedKind } from "@/lib/engine/report-advanced";
import { AdvancedChartBlock, ChartIssues } from "@/components/workbench/report-advanced-charts";

function CompletenessBar({
  label,
  hint,
  pct,
  weak,
}: {
  label: string;
  hint?: string;
  pct: number;
  weak?: string[];
}) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between gap-2 text-xs">
        <span className="font-semibold">
          {label}
          {hint ? <span className="font-normal text-muted-foreground"> {hint}</span> : null}
        </span>
        <span className={pct < 80 ? "font-mono text-amber-500" : "font-mono text-emerald-500"}>{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${pct < 80 ? "bg-amber-500" : "bg-cyan-500"}`} style={{ width: `${pct}%` }} />
      </div>
      {weak && weak.length > 0 ? (
        <p className="font-mono text-[10px] text-amber-500">Faibles : {weak.slice(0, 6).join(", ")}</p>
      ) : null}
    </div>
  );
}

export function CompletenessBlock({ project, block }: { project: Project; block?: ReportBlock }) {
  const { summaries, leftover } = summarizeGroups(block ? { ...project, codebook: completenessVariables(project, block) } : project, project.report?.groups);
  return (
    <div className="space-y-3">
      {summaries.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {tr(
            `${summaries.reduce((sum, group) => sum + group.count, 0)} variables regroupées en ${summaries.length} groupe${summaries.length > 1 ? "s" : ""}.`,
            `${summaries.reduce((sum, group) => sum + group.count, 0)} variables grouped into ${summaries.length} group${summaries.length > 1 ? "s" : ""}.`,
          )}
        </p>
      )}
      {summaries.map((group) => (
        <CompletenessBar
          key={group.id}
          label={group.name}
          hint={`(${group.count} var.)`}
          pct={group.avgCompleteness}
          weak={group.weak}
        />
      ))}
      {leftover.map((variable) => (
        <CompletenessBar
          key={variable.name}
          label={variable.name}
          pct={completeness(project.clean.table, variable)}
        />
      ))}
    </div>
  );
}

export function HistogramBlock({ project, variable }: { project: Project; variable?: string }) {
  const name = variable || project.codebook.find((item) => item.type === "numeric")?.name;
  const data = name ? histogramBins(project.clean.table, name) : [];
  if (!name) return <p className="text-xs text-muted-foreground">{tr("Aucune variable numérique.", "No numeric variable.")}</p>;
  return (
    <div className="h-52">
      <p className="mb-2 font-mono text-xs text-muted-foreground">{name}</p>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip />
          <Bar dataKey="count" fill="#06b6d4" radius={[6, 6, 0, 0]} name="Effectif" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FrequenciesBlock({ project, variable }: { project: Project; variable?: string }) {
  const name =
    variable ||
    project.codebook.find((item) => item.type === "categorical" || item.type === "binary")?.name;
  const data = name ? frequencyTable(project.clean.table, name) : [];
  if (!name) return <p className="text-xs text-muted-foreground">{tr("Aucune variable catégorielle.", "No categorical variable.")}</p>;
  return (
    <div className="h-52">
      <p className="mb-2 font-mono text-xs text-muted-foreground">{name}</p>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis type="number" tick={{ fontSize: 10 }} />
          <YAxis type="category" dataKey="label" width={90} tick={{ fontSize: 10 }} />
          <Tooltip />
          <Bar dataKey="count" fill="#6366f1" radius={[0, 6, 6, 0]} name="Effectif" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CrosstabBlock({
  project,
  variable,
  variable2,
}: {
  project: Project;
  variable?: string;
  variable2?: string;
}) {
  if (!variable || !variable2) return <p className="text-xs text-muted-foreground">Choisissez deux variables.</p>;
  const table = crosstab(project.clean.table, variable, variable2);
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 font-mono text-xs text-muted-foreground">
        {variable} × {variable2}
      </p>
      <table className="w-full text-left text-xs">
        <thead>
          <tr>
            <th className="p-2">{variable}</th>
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
    </div>
  );
}

export function CodebookBlock({ project }: { project: Project }) {
  const { summaries, leftover } = summarizeGroups(project, project.report?.groups);
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-muted-foreground">
        <tr>
          <th className="p-2">{summaries.length ? tr("Groupe / variable", "Group / variable") : "Variable"}</th>
          <th className="p-2">{summaries.length ? "N var." : tr("Libellé", "Label")}</th>
          <th className="p-2">{summaries.length ? tr("Complétude moy.", "Avg. completeness") : "Type"}</th>
          <th className="p-2">{summaries.length ? tr("Contenu", "Content") : tr("Rôle", "Role")}</th>
        </tr>
      </thead>
      <tbody>
        {summaries.map((group) => (
          <tr key={group.id} className="border-t border-border">
            <td className="p-2 font-semibold">{group.name}</td>
            <td className="p-2 font-mono">{group.count}</td>
            <td className="p-2 font-mono">{group.avgCompleteness}%</td>
            <td className="p-2 text-muted-foreground">
              {group.names.slice(0, 4).join(", ")}
              {group.names.length > 4 ? ` + ${group.names.length - 4}` : ""}
            </td>
          </tr>
        ))}
        {leftover.map((variable) => (
          <tr key={variable.name} className="border-t border-border">
            <td className="max-w-56 p-2 font-mono text-cyan-500">
              <TruncatedText text={variable.name} />
            </td>
            <td className="p-2">{summaries.length ? "1" : variable.label}</td>
            <td className="p-2">{summaries.length ? `${completeness(project.clean.table, variable)}%` : variable.type}</td>
            <td className="p-2">{summaries.length ? variable.label : roleLabel(variable.role)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function KpiBlock({ project, block }: { project: Project; block: ReportBlock }) {
  const items = kpiRows(project, block);
  if (!items.length) {
    return (
      <p className="text-xs text-muted-foreground">
        {tr("Aucun indicateur choisi. Cliquez sur « Choisir les indicateurs ».", "No indicator chosen. Click “Choose indicators”.")}
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="kpi-grid">
      {items.map(([label, value], index) => (
        <div key={`${index}-${label}`} className="min-w-0 rounded-xl border border-border bg-background p-3">
          <p className="line-clamp-2 break-words text-[10px] font-semibold uppercase tracking-wider text-muted-foreground" {...tipProps(label)}>
            {label}
          </p>
          <p className="text-xl font-semibold text-cyan-500">{value}</p>
        </div>
      ))}
    </div>
  );
}

export function RulesBlock({ project }: { project: Project }) {
  const active = project.rules.filter((rule) => rule.active);
  return (
    <ul className="space-y-1 text-xs">
      {active.map((rule) => (
        <li key={rule.id}>
          <span className="font-mono text-cyan-500">{rule.id}</span> — {rule.name} ({RULE_ACTION_LABEL[rule.action] ?? rule.action})
        </li>
      ))}
    </ul>
  );
}

/** Phrases de lecture sous un graphique (« 48 % des enfants sont de sexe féminin »). */
export function InsightsBox({ project, block, onEdit }: { project: Project; block: ReportBlock; onEdit?: (lines: string[]) => void }) {
  const lines = blockInsights(project, block);
  if (!lines.length) return null;
  return (
    <aside className="mt-3 rounded-xl border-l-4 border-cyan-500 bg-cyan-500/5 px-4 py-3 text-sm" data-testid="report-insights">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
          <Lightbulb className="size-3.5" aria-hidden />
          {insightsHeading()}
        </p>
        {onEdit && (
          <button
            type="button"
            className="no-print ml-auto text-xs font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => onEdit(lines)}
            {...tipProps(tr("Copier ces phrases dans un paragraphe modifiable, juste en dessous", "Copy these sentences into an editable paragraph, just below"))}
          >
            {tr("Modifier le texte", "Edit the text")}
          </button>
        )}
      </div>
      <ul className="space-y-1 leading-6">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </aside>
  );
}

export function ReportBlockView({ project, block, onEditInsights }: { project: Project; block: ReportBlock; onEditInsights?: (lines: string[]) => void }) {
  if (block.kind === "kpis") return <KpiBlock project={project} block={block} />;
  if (isAdvancedKind(block.kind)) return <AdvancedChartBlock project={project} block={block} />;
  if (block.kind === "completeness") {
    return (
      <>
        <ChartIssues issues={basicChartIssues(project, block)} />
        <CompletenessBlock project={project} block={block} />
      </>
    );
  }
  if (block.kind === "histogram" || block.kind === "frequencies" || block.kind === "crosstab") {
    const issues = basicChartIssues(project, block);
    if (issues.some((issue) => issue.level === "error")) return <ChartIssues issues={issues} />;
    return (
      <>
        <ChartIssues issues={issues} />
        {block.kind === "histogram" && <HistogramBlock project={project} variable={block.variable} />}
        {block.kind === "frequencies" && <FrequenciesBlock project={project} variable={block.variable} />}
        {block.kind === "crosstab" && <CrosstabBlock project={project} variable={block.variable} variable2={block.variable2} />}
        <InsightsBox project={project} block={block} onEdit={onEditInsights} />
      </>
    );
  }
  if (block.kind === "codebook") return <CodebookBlock project={project} />;
  if (block.kind === "rules") return <RulesBlock project={project} />;
  return null;
}

export { formatNumber };
