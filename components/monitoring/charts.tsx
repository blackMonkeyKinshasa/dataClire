"use client";

import { FieldHelp } from "@/components/ui/field-help";
import { useId, type ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Info } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { StatusPill, type Status } from "@/components/monitoring/ui";
import { PERIODS, type Delta, type Period, type QuotaState } from "@/lib/monitoring/dashboard";
import { formatNumber, numberLocale, tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/*
 * Graphiques des tableaux de bord (skill dataviz) : couleurs de série dans l'ordre fixe
 * (--series-N), jamais celles des statuts ; texte en encre ; un seul axe de valeurs ;
 * bulle au survol sur chaque marque ; vue tableau sous chaque graphique.
 */

const INK = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const GRID = "var(--grid)";
const tick = { fontSize: 11, fill: MUTED };
const legendText = (value: string) => <span style={{ color: INK }}>{value}</span>;

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

export type SeriesKey = { key: string; label: string; color?: string };

function shortDay(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  return new Intl.DateTimeFormat(numberLocale(), { day: "numeric", month: "short" }).format(date);
}

const n = (value: unknown, digits = 0) => (value == null || value === "" ? "—" : formatNumber(Number(value), { maximumFractionDigits: digits }));

// ---------------------------------------------------------------------------- période

/** Choix de la période : boutons radio natifs (un seul arrêt de tabulation, flèches). */
export function PeriodPicker({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  const name = useId();
  return (
    <fieldset className="flex items-center gap-2">
      <legend className="sr-only">{tr("Période", "Period")}</legend>
      <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
        {PERIODS.map((period) => (
          <label
            key={period}
            className="relative flex min-h-10 cursor-pointer items-center rounded-md px-3 text-sm font-semibold text-muted-foreground has-[:checked]:bg-muted has-[:checked]:text-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
          >
            <input type="radio" name={name} value={period} checked={value === period} onChange={() => onChange(period)} className="sr-only" />
            {tr(`${period} j`, `${period} d`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------- chiffres clés

/** Rangée de chiffres clés dans un seul cadre, séparés par des filets. */
export function KpiStrip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 xl:grid-cols-4 [&>*]:border-border max-sm:[&>*+*]:border-t sm:max-xl:[&>*:nth-child(n+3)]:border-t sm:max-xl:[&>*:nth-child(even)]:border-l xl:[&>*+*]:border-l">
      {children}
    </section>
  );
}

export function Kpi({
  label,
  value,
  hint,
  delta,
  goodWhen = "up",
  spark,
  status,
  periodLabel,
  help,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  delta?: Delta;
  /** Sens souhaitable : une hausse des erreurs n'est pas une bonne nouvelle. */
  goodWhen?: "up" | "down" | "neutral";
  spark?: number[];
  status?: Status;
  periodLabel?: string;
  /** Ce que signifie le chiffre, dans une bulle « ? ». */
  help?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 p-4">
      <div className="flex items-center gap-1 text-sm text-muted-foreground">
        <p>{label}</p>
        {help ? <FieldHelp text={help} label={tr(`Aide : ${label}`, `Help: ${label}`)} /> : null}
      </div>
      <div className="flex items-end justify-between gap-3">
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {spark && spark.length > 1 ? <Sparkline values={spark} /> : null}
      </div>
      {delta ? <DeltaText delta={delta} goodWhen={goodWhen} periodLabel={periodLabel} /> : null}
      {status || hint ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {status ? <StatusPill status={status} /> : null}
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function DeltaText({ delta, goodWhen, periodLabel }: { delta: Delta; goodWhen: "up" | "down" | "neutral"; periodLabel?: string }) {
  const Icon = delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : ArrowRight;
  const good = goodWhen === "neutral" || delta.direction === "flat" ? null : delta.direction === goodWhen;
  const tone = good == null ? "text-muted-foreground" : good ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400";
  const amount =
    delta.pct == null ? (delta.direction === "up" ? tr("nouveau", "new") : tr("stable", "steady"))
    : delta.direction === "flat" ? tr("stable", "steady")
    : `${delta.pct > 0 ? "+" : ""}${delta.pct} %`;
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      <Icon className={cn("size-3.5", tone)} aria-hidden />
      <span className={cn("font-semibold", tone)}>{amount}</span>
      {periodLabel ? <span>{periodLabel}</span> : null}
    </p>
  );
}

/** Tendance miniature, décorative : la valeur et l'écart sont écrits à côté. */
export function Sparkline({ values, width = 88, height = 28 }: { values: number[]; width?: number; height?: number }) {
  const max = Math.max(...values, 1);
  const step = width / Math.max(values.length - 1, 1);
  const points = values.map((value, index) => `${(index * step).toFixed(1)},${(height - 2 - (value / max) * (height - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="shrink-0 overflow-visible">
      <polyline points={points} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------- cadre de graphique

/** Carte de graphique : titre, pourquoi on le regarde, graphique, chiffres en tableau. */
export function ChartCard({
  title,
  why,
  children,
  table,
  action,
  className,
}: {
  title: string;
  why?: string;
  children: ReactNode;
  table?: { columns: string[]; rows: Array<Array<ReactNode>> };
  action?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("min-w-0 rounded-xl border border-border bg-card p-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={id} className="text-base font-semibold">{title}</h3>
          {why ? <p className="mt-0.5 text-sm text-muted-foreground">{why}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
      {table && table.rows.length ? (
        <details className="mt-3 text-sm">
          <summary className="inline-flex min-h-9 cursor-pointer items-center text-xs font-semibold text-muted-foreground hover:text-foreground">
            {tr("Voir les chiffres", "Show the figures")}
          </summary>
          <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label={title}>
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
                <tr>{table.columns.map((column, index) => <th key={column} scope="col" className={cn("px-3 py-1.5 font-semibold", index > 0 && "text-right")}>{column}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.map((row, r) => (
                  <tr key={r} className="border-t border-border">
                    {row.map((cell, c) => <td key={c} className={cn("px-3 py-1.5", c > 0 && "text-right tabular-nums")}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </section>
  );
}

export function EmptyChart({ children }: { children: ReactNode }) {
  return (
    <p className="flex min-h-40 items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
      <Info className="size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

/** Tableau « jour + séries » pour la vue tableau d'un graphique quotidien. */
export function dailyTable(data: Array<Record<string, unknown>>, keys: SeriesKey[]) {
  return {
    columns: [tr("Jour", "Day"), ...keys.map((key) => key.label)],
    rows: [...data].reverse().map((row) => [shortDay(String(row.day)), ...keys.map((key) => n(row[key.key], 1))]),
  };
}

// ---------------------------------------------------------------------------- séries quotidiennes

/** Barres par jour ; empilées si plusieurs séries (parts d'un même total). */
export function DailyBars({ data, keys, height = 220, stacked = true }: { data: Array<Record<string, unknown>>; keys: SeriesKey[]; height?: number; stacked?: boolean }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 3" />
          <XAxis dataKey="day" tickFormatter={shortDay} tick={tick} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />
          <YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            labelFormatter={(day) => shortDay(String(day))}
            formatter={(value, name) => [n(value), name]}
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: INK, fontSize: 12 }}
          />
          {keys.length > 1 ? <Legend verticalAlign="top" align="left" height={28} iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} formatter={legendText} /> : null}
          {keys.map((key, index) => (
            <Bar
              key={key.key}
              dataKey={key.key}
              name={key.label}
              stackId={stacked ? "s" : undefined}
              fill={key.color ?? SERIES[index]}
              stroke="var(--card)"
              strokeWidth={stacked && keys.length > 1 ? 1 : 0}
              radius={!stacked || index === keys.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={28}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Courbes par jour (au plus 3 séries, même unité). `target` trace une ligne de référence. */
export function DailyLines({
  data,
  keys,
  height = 220,
  unit,
  target,
}: {
  data: Array<Record<string, unknown>>;
  keys: SeriesKey[];
  height?: number;
  unit?: string;
  target?: { value: number; label: string };
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 3" />
          <XAxis dataKey="day" tickFormatter={shortDay} tick={tick} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ stroke: MUTED, strokeDasharray: "3 3" }}
            labelFormatter={(day) => shortDay(String(day))}
            formatter={(value, name) => [`${n(value, 1)}${unit ? ` ${unit}` : ""}`, name]}
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: INK, fontSize: 12 }}
          />
          {keys.length > 1 ? <Legend verticalAlign="top" align="left" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={legendText} /> : null}
          {target ? (
            <ReferenceLine y={target.value} stroke={MUTED} strokeDasharray="4 4" label={{ value: target.label, position: "insideTopRight", fill: MUTED, fontSize: 11 }} />
          ) : null}
          {keys.map((key, index) => (
            <Line
              key={key.key}
              type="monotone"
              dataKey={key.key}
              name={key.label}
              stroke={key.color ?? SERIES[index]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------- quotas

const QUOTA_STATUS: Record<QuotaState, Status | undefined> = { ok: "ok", warning: "warning", critical: "critical", none: undefined };

/**
 * Consommation face à la limite : barre pleine = utilisé, trait vertical = projection de
 * fin de mois. Statut écrit (icône + mot), pas seulement la couleur.
 */
export function QuotaBar({
  label,
  used,
  limit,
  ratio,
  projected,
  state,
  format = (value) => n(value),
  why,
}: {
  label: string;
  used: number;
  limit: number | null | undefined;
  ratio: number | null;
  projected: number | null;
  state: QuotaState;
  format?: (value: number) => string;
  why?: string;
}) {
  const fill = Math.min(1, ratio ?? 0);
  const marker = projected != null ? Math.min(1, projected) : null;
  return (
    <div className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-sm tabular-nums">
          <span className="font-semibold">{format(used)}</span>
          <span className="text-muted-foreground"> / {limit == null ? tr("illimité", "unlimited") : format(limit)}</span>
        </p>
      </div>
      {limit != null ? (
        <div className="relative h-2 rounded-full bg-muted" role="img" aria-label={`${label} : ${Math.round((ratio ?? 0) * 100)} %`}>
          <div
            className={cn(
              "h-full rounded-full",
              state === "critical" ? "bg-rose-600 dark:bg-rose-400" : state === "warning" ? "bg-amber-500" : "bg-[var(--series-1)]",
            )}
            style={{ width: `${Math.max(fill * 100, fill > 0 ? 1.5 : 0)}%` }}
          />
          {marker != null && projected! > (ratio ?? 0) ? (
            <span className="absolute -top-1 h-4 w-0.5 rounded bg-foreground" style={{ left: `calc(${marker * 100}% - 1px)` }} aria-hidden />
          ) : null}
        </div>
      ) : null}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {QUOTA_STATUS[state] ? <StatusPill status={QUOTA_STATUS[state]!} label={`${Math.round((ratio ?? 0) * 100)} %`} /> : null}
        {projected != null ? (
          <span>{tr(`Fin de mois au rythme actuel : ${Math.round(projected * 100)} %`, `End of month at current pace: ${Math.round(projected * 100)}%`)}</span>
        ) : null}
        {why ? <span>{why}</span> : null}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------- classements

/** Barres horizontales triées (classement), étiquette et valeur écrites en clair. */
export function RankBars({ rows, format = (value) => n(value, 1), max: fixedMax }: { rows: Array<{ label: string; value: number | null; note?: ReactNode }>; format?: (value: number) => string; max?: number }) {
  const max = fixedMax ?? Math.max(...rows.map((row) => row.value ?? 0), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[minmax(6rem,10rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate" title={row.label}>{row.label}</span>
          <span className="h-2 rounded-full bg-muted" aria-hidden>
            <span className="block h-full rounded-full bg-[var(--series-1)]" style={{ width: `${((row.value ?? 0) / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums">
            <span className="font-semibold">{row.value == null ? "—" : format(row.value)}</span>
            {row.note ? <span className="ml-1 text-xs text-muted-foreground">{row.note}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Une barre à 100 % découpée en parts (au plus 8), avec légende écrite. */
export function ShareBar({ parts, label }: { parts: Array<{ label: string; value: number }>; label: string }) {
  const sum = parts.reduce((acc, part) => acc + part.value, 0);
  if (!sum) return null;
  return (
    <div className="space-y-2">
      <div className="flex h-3 overflow-hidden rounded-full" role="img" aria-label={`${label} : ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
        {parts.filter((part) => part.value > 0).map((part, index) => (
          <span key={part.label} title={`${part.label} : ${part.value}`} className="h-full border-r-2 border-card last:border-r-0" style={{ width: `${(part.value / sum) * 100}%`, background: `var(--series-${index + 1})` }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {parts.filter((part) => part.value > 0).map((part, index) => (
          <li key={part.label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: `var(--series-${index + 1})` }} aria-hidden />
            {part.label} <span className="font-semibold tabular-nums">{n(part.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------- rétention

/**
 * Rétention par cohorte hebdomadaire : une ligne par semaine d'inscription, une colonne
 * par semaine écoulée. Échelle séquentielle d'une seule teinte ; la valeur est écrite.
 */
export function RetentionGrid({ cohorts }: { cohorts: Array<{ week: string; size: number; retention: Array<number | null> }> }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={tr("Rétention par cohorte", "Cohort retention")}>
      <table className="w-full min-w-[28rem] border-separate border-spacing-1 text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="text-left font-semibold">{tr("Semaine d'inscription", "Sign-up week")}</th>
            <th scope="col" className="text-right font-semibold">{tr("Comptes", "Accounts")}</th>
            {[1, 2, 3, 4].map((week) => <th key={week} scope="col" className="text-center font-semibold">{tr(`S+${week}`, `W+${week}`)}</th>)}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((cohort) => (
            <tr key={cohort.week}>
              <th scope="row" className="py-1 text-left font-normal">{shortDay(cohort.week)}</th>
              <td className="text-right tabular-nums">{n(cohort.size)}</td>
              {cohort.retention.map((value, index) => (
                <td
                  key={index}
                  className="h-8 rounded-md text-center font-semibold tabular-nums"
                  style={
                    value == null
                      ? undefined
                      : { background: `color-mix(in oklab, var(--series-1) ${Math.round(12 + value * 0.8)}%, var(--card))`, color: value > 55 ? "#fff" : INK }
                  }
                >
                  {value == null ? <span className="text-muted-foreground">·</span> : `${n(value)} %`}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
