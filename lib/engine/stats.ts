import type { CodebookVariable, DataRow } from "@/types";

function numericValues(rows: DataRow[], name: string) {
  return rows
    .map((row) => row[name])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
}

export function mean(values: number[]) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function quantile(values: number[], q: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] === undefined
    ? sorted[base]
    : sorted[base] + rest * (sorted[base + 1] - sorted[base]);
}

export function std(values: number[]) {
  if (values.length < 2) return null;
  const avg = mean(values)!;
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function completeness(rows: DataRow[], variable: CodebookVariable) {
  if (!rows.length) return 0;
  const missing = new Set(variable.missingValues.map(String));
  const filled = rows.filter((row) => {
    const value = row[variable.name];
    if (value === null || value === undefined || value === "") return false;
    if (missing.has(String(value))) return false;
    return true;
  }).length;
  return Math.round((filled / rows.length) * 100);
}

export function describeNumeric(rows: DataRow[], name: string) {
  const values = numericValues(rows, name);
  return {
    n: values.length,
    missing: rows.length - values.length,
    mean: mean(values),
    median: quantile(values, 0.5),
    sd: std(values),
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    q1: quantile(values, 0.25),
    q3: quantile(values, 0.75),
  };
}

export function frequencyTable(rows: DataRow[], name: string, limit = 8) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = row[name];
    const key = value === null || value === undefined || value === "" ? "Manquant" : String(value);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

export function histogramBins(rows: DataRow[], name: string, bins = 8) {
  const values = numericValues(rows, name);
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) return [{ label: String(min), count: values.length, x: min }];
  const width = (max - min) / bins;
  const buckets = Array.from({ length: bins }, (_, index) => ({
    from: min + index * width,
    to: min + (index + 1) * width,
    count: 0,
  }));
  for (const value of values) {
    const idx = Math.min(bins - 1, Math.floor((value - min) / width));
    buckets[idx].count += 1;
  }
  return buckets.map((bucket) => ({
    label: `${bucket.from.toFixed(0)}–${bucket.to.toFixed(0)}`,
    count: bucket.count,
    x: bucket.from,
  }));
}

export function crosstab(rows: DataRow[], rowVar: string, colVar: string) {
  const columns = new Set<string>();
  const table = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const r = row[rowVar] == null || row[rowVar] === "" ? "Manquant" : String(row[rowVar]);
    const c = row[colVar] == null || row[colVar] === "" ? "Manquant" : String(row[colVar]);
    columns.add(c);
    if (!table.has(r)) table.set(r, new Map());
    const inner = table.get(r)!;
    inner.set(c, (inner.get(c) ?? 0) + 1);
  }
  const colNames = [...columns];
  const data = [...table.entries()].map(([rowKey, counts]) => {
    const next: Record<string, string | number> = { row: rowKey };
    for (const col of colNames) next[col] = counts.get(col) ?? 0;
    return next;
  });
  return { columns: colNames, data };
}

export { numericValues };
