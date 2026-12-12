import { numericColumn, wasmFor } from "@/lib/engine/kernels";
import { cellOf, getColumn, type ColumnarTable } from "@/lib/engine/table";
import type { CellValue, CodebookVariable, DataRow } from "@/types";

/**
 * Source de données des statistiques : lignes (tests, scripts) ou table colonnaire
 * (résultat du pipeline gardé par l'interface). Mêmes résultats dans les deux cas.
 */
export type StatSource = DataRow[] | ColumnarTable;

export function sourceLength(source: StatSource) {
  return Array.isArray(source) ? source.length : source.rowCount;
}

/** Parcourt les valeurs d'une variable sans matérialiser de lignes. */
function forEachValue(source: StatSource, name: string, visit: (value: CellValue | undefined) => void) {
  if (Array.isArray(source)) {
    for (const row of source) visit(row[name] as CellValue | undefined);
    return;
  }
  const column = getColumn(source, name);
  if (!column) {
    for (let i = 0; i < source.rowCount; i += 1) visit(undefined);
    return;
  }
  for (let i = 0; i < source.rowCount; i += 1) visit(cellOf(column, i));
}

function numericValues(source: StatSource, name: string): number[] {
  const out: number[] = [];
  forEachValue(source, name, (value) => {
    if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  });
  return out;
}

export function mean(values: number[]) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Min / max sans `Math.min(...values)` (débordement de pile au-delà de ~100 000 valeurs). */
export function extent(values: ArrayLike<number>): { min: number; max: number } | null {
  if (!values.length) return null;
  let min = values[0];
  let max = values[0];
  for (let i = 1; i < values.length; i += 1) {
    const value = values[i];
    if (value < min) min = value;
    else if (value > max) max = value;
  }
  return { min, max };
}

function quantileSorted(sorted: ArrayLike<number>, q: number) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] === undefined
    ? sorted[base]
    : sorted[base] + rest * (sorted[base + 1] - sorted[base]);
}

export function quantile(values: number[], q: number) {
  if (!values.length) return null;
  return quantileSorted(Float64Array.from(values).sort(), q);
}

export function std(values: number[]) {
  if (values.length < 2) return null;
  const avg = mean(values)!;
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function completeness(source: StatSource, variable: CodebookVariable) {
  const total = sourceLength(source);
  if (!total) return 0;
  const missing = new Set(variable.missingValues.map(String));
  let filled = 0;
  forEachValue(source, variable.name, (value) => {
    if (value === null || value === undefined || value === "") return;
    if (missing.size && missing.has(String(value))) return;
    filled += 1;
  });
  return Math.round((filled / total) * 100);
}

export function describeNumeric(source: StatSource, name: string) {
  const total = sourceLength(source);
  const wasm = wasmFor(total);
  if (wasm) {
    const result = wasm.describe(numericColumn(source, name));
    return {
      n: result.n,
      missing: total - result.n,
      mean: result.mean,
      median: result.median,
      sd: result.sd,
      min: result.min,
      max: result.max,
      q1: result.q1,
      q3: result.q3,
    };
  }
  const values = numericValues(source, name);
  // Un seul tri (natif, Float64Array) pour la médiane et les quartiles.
  const sorted = Float64Array.from(values).sort();
  return {
    n: values.length,
    missing: total - values.length,
    mean: mean(values),
    median: quantileSorted(sorted, 0.5),
    sd: std(values),
    min: sorted.length ? sorted[0] : null,
    max: sorted.length ? sorted[sorted.length - 1] : null,
    q1: quantileSorted(sorted, 0.25),
    q3: quantileSorted(sorted, 0.75),
  };
}

function labelOf(value: CellValue | undefined) {
  return value === null || value === undefined || value === "" ? "Manquant" : String(value);
}

export function frequencyTable(source: StatSource, name: string, limit = 8) {
  const counts = new Map<string, number>();
  forEachValue(source, name, (value) => {
    const key = labelOf(value);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

/** Pas « rond » (1, 2, 2,5, 5 × 10^k) le plus proche de l'étendue / nombre de classes visé. */
function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

function formatBound(value: number, step: number) {
  const digits = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
  return value.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}

/**
 * Histogramme à classes de largeur « ronde » (80–90, 90–100…) : lisible dans un rapport.
 * `bins` est un nombre de classes visé ; la valeur max tombe dans la dernière classe.
 */
export function histogramBins(source: StatSource, name: string, bins = 8) {
  const values = numericValues(source, name);
  const range = extent(values);
  if (!range) return [];
  const { min, max } = range;
  if (min === max) return [{ label: String(min), count: values.length, x: min }];
  const step = niceStep((max - min) / bins);
  const start = Math.floor(min / step) * step;
  // Une valeur max posée sur une borne reste dans la dernière classe (fermée à droite).
  const count = Math.max(1, Math.ceil((max - start) / step - 1e-9));
  const buckets = Array.from({ length: count }, (_, index) => ({
    from: start + index * step,
    to: start + (index + 1) * step,
    count: 0,
  }));
  for (const value of values) {
    const idx = Math.min(count - 1, Math.floor((value - start) / step + 1e-9));
    buckets[idx].count += 1;
  }
  return buckets.map((bucket) => ({
    label: `${formatBound(bucket.from, step)}–${formatBound(bucket.to, step)}`,
    count: bucket.count,
    x: bucket.from,
  }));
}

export function crosstab(source: StatSource, rowVar: string, colVar: string) {
  const rowLabels: string[] = [];
  forEachValue(source, rowVar, (value) => rowLabels.push(labelOf(value)));
  const columns = new Set<string>();
  const table = new Map<string, Map<string, number>>();
  let index = 0;
  forEachValue(source, colVar, (value) => {
    const r = rowLabels[index];
    index += 1;
    const c = labelOf(value);
    columns.add(c);
    let inner = table.get(r);
    if (!inner) {
      inner = new Map();
      table.set(r, inner);
    }
    inner.set(c, (inner.get(c) ?? 0) + 1);
  });
  const colNames = [...columns];
  const data = [...table.entries()].map(([rowKey, counts]) => {
    const next: Record<string, string | number> = { row: rowKey };
    for (const col of colNames) next[col] = counts.get(col) ?? 0;
    return next;
  });
  return { columns: colNames, data };
}

export { numericValues };
