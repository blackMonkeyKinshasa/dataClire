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

export function CompletenessBlock({ project }: { project: Project }) {
  const { summaries, leftover } = summarizeGroups(project, project.report?.groups);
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
          <p className="line-clamp-2 break-words text-[10px] font-bold uppercase tracking-wider text-muted-foreground" {...tipProps(label)}>
            {label}
          </p>
          <p className="text-xl font-black text-cyan-500">{value}</p>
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

export function ReportBlockView({ project, block }: { project: Project; block: ReportBlock }) {
  if (block.kind === "kpis") return <KpiBlock project={project} block={block} />;
  if (block.kind === "completeness") return <CompletenessBlock project={project} />;
  if (block.kind === "histogram") return <HistogramBlock project={project} variable={block.variable} />;
  if (block.kind === "frequencies") return <FrequenciesBlock project={project} variable={block.variable} />;
  if (block.kind === "crosstab") {
    return <CrosstabBlock project={project} variable={block.variable} variable2={block.variable2} />;
  }
  if (block.kind === "codebook") return <CodebookBlock project={project} />;
  if (block.kind === "rules") return <RulesBlock project={project} />;
  return null;
}

export { formatNumber };
