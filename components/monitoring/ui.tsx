"use client";

import { useId, type ReactNode } from "react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatNumber, tr } from "@/lib/i18n";
import { cn, formatBytes, formatDateTime } from "@/lib/utils";

/** Tuile de chiffre : libellé, valeur, contexte. Texte en encre normale, jamais en couleur de série. */
export function StatTile({ label, value, hint, status }: { label: string; value: ReactNode; hint?: ReactNode; status?: Status }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{value}</p>
      {hint || status ? (
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {status ? <StatusPill status={status} /> : null}
          {hint}
        </p>
      ) : null}
    </Card>
  );
}

export type Status = "ok" | "degraded" | "down" | "warning" | "critical" | "info";

const STATUS: Record<Status, { icon: typeof Info; className: string; label: () => string }> = {
  ok: { icon: CheckCircle2, className: "text-emerald-700 dark:text-emerald-400", label: () => tr("Normal", "Healthy") },
  info: { icon: Info, className: "text-cyan-700 dark:text-cyan-400", label: () => tr("Info", "Info") },
  degraded: { icon: AlertTriangle, className: "text-amber-700 dark:text-amber-400", label: () => tr("Ralenti", "Degraded") },
  warning: { icon: AlertTriangle, className: "text-amber-700 dark:text-amber-400", label: () => tr("Attention", "Warning") },
  down: { icon: AlertOctagon, className: "text-rose-700 dark:text-rose-400", label: () => tr("En panne", "Down") },
  critical: { icon: AlertOctagon, className: "text-rose-700 dark:text-rose-400", label: () => tr("Critique", "Critical") },
};

/** État = icône + mot, jamais la couleur seule. */
export function StatusPill({ status, label }: { status: Status; label?: string }) {
  const meta = STATUS[status] ?? STATUS.info;
  const Icon = meta.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 font-semibold", meta.className)}>
      <Icon className="size-3.5" aria-hidden />
      {label ?? meta.label()}
    </span>
  );
}

export type Column<T> = { key: string; label: string; numeric?: boolean; render: (row: T) => ReactNode };

/** Tableau sémantique défilant (région focalisable, en-têtes collants, légende). */
export function DataTable<T>({ caption, columns, rows, rowKey, empty }: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  empty?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <h2 id={id} className="text-base font-semibold">{caption}</h2>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          {empty ?? tr("Rien à signaler.", "Nothing to report.")}
        </p>
      ) : (
        <div role="region" aria-labelledby={id} tabIndex={0} className="max-h-[28rem] overflow-auto rounded-xl border border-border focus-visible:ring-2 focus-visible:ring-cyan-500">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
              <tr>
                {columns.map((column) => (
                  <th key={column.key} scope="col" className={cn("px-3 py-2 font-semibold whitespace-nowrap", column.numeric && "text-right")}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={rowKey(row, index)} className="border-t border-border">
                  {columns.map((column) => (
                    <td key={column.key} className={cn("px-3 py-2 align-top", column.numeric && "text-right font-mono tabular-nums")}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const formatCount = (value: unknown) => (value == null ? "—" : formatNumber(Number(value)));

export const fmt = {
  n: formatCount,
  bytes: (value: unknown) => (value == null ? "—" : formatBytes(Number(value))),
  date: (value: unknown) => (value ? formatDateTime(String(value)) : "—"),
  /** « 12 / 25 » ou « 12 » si pas de limite. */
  of: (used: unknown, limit: unknown, format: (v: unknown) => string = formatCount): string =>
    limit == null ? format(used) : `${format(used)} / ${format(limit)}`,
};

export function usageStatus(used: unknown, limit: unknown): Status | undefined {
  if (limit == null || !Number(limit)) return undefined;
  const ratio = Number(used) / Number(limit);
  return ratio >= 1 ? "critical" : ratio >= 0.8 ? "warning" : "ok";
}
