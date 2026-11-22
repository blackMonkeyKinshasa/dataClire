/**
 * Banc d'essai Rust/WASM vs JS sur les noyaux numériques du moteur.
 * Usage : npm run wasm:bench  (après npm run wasm:build)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { instantiateKernels } from "@/lib/engine/wasm-kernels";
import { describeNumeric } from "@/lib/engine/stats";
import { detectOutliers } from "@/lib/engine/wrangle";
import type { DataRow } from "@/types";

/** Version JS « colonnaire » de référence (Float64Array + tri natif). */
function describeTyped(values: Float64Array) {
  const sorted = values.filter(Number.isFinite).sort();
  const n = sorted.length;
  let mean = 0;
  let m2 = 0;
  for (let i = 0; i < n; i += 1) {
    const delta = sorted[i] - mean;
    mean += delta / (i + 1);
    m2 += delta * (sorted[i] - mean);
  }
  const q = (p: number) => {
    const pos = (n - 1) * p;
    const base = Math.floor(pos);
    return base + 1 < n ? sorted[base] + (pos - base) * (sorted[base + 1] - sorted[base]) : sorted[base];
  };
  return { n, mean, sd: Math.sqrt(m2 / (n - 1)), min: sorted[0], q1: q(0.25), median: q(0.5), q3: q(0.75), max: sorted[n - 1] };
}

function time(fn: () => unknown, repeat = 7) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < repeat; i += 1) {
    const started = performance.now();
    fn();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

async function main() {
  const wasmPath = join(process.cwd(), "public", "engine", "dataclira_core.wasm");
  const kernels = await instantiateKernels(readFileSync(wasmPath));

  for (const size of [25_000, 250_000, 2_000_000]) {
    let seed = 42;
    const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
    const column = new Float64Array(size);
    for (let i = 0; i < size; i += 1) column[i] = i % 97 === 0 ? Number.NaN : random() * 1000 + (i % 500 === 0 ? 50_000 : 0);
    const rows: DataRow[] =
      size <= 250_000
        ? Array.from(column, (value, index) => ({ _id: index + 1, _anomalies: [], _flags: [], x: Number.isNaN(value) ? null : value }))
        : [];

    const wasm = kernels.describe(column);
    const js = describeTyped(column);
    const drift = Math.max(
      Math.abs(wasm.mean! - js.mean),
      Math.abs(wasm.q1! - js.q1),
      Math.abs(wasm.q3! - js.q3),
      Math.abs(wasm.sd! - js.sd),
    );

    const tRows = rows.length ? time(() => describeNumeric(rows, "x"), 3) : Number.NaN;
    const tTyped = time(() => describeTyped(column));
    const tWasm = time(() => kernels.describe(column));
    const tOutRows = rows.length ? time(() => detectOutliers(rows, "x", "iqr", 1.5), 3) : Number.NaN;
    const tOutWasm = time(() => kernels.outliers(column, "iqr", 1.5));

    const fmt = (ms: number) => (Number.isNaN(ms) ? "   —   " : `${ms.toFixed(1).padStart(7)} ms`);
    console.log(`\n${size.toLocaleString("fr-FR")} valeurs (écart max WASM/JS : ${drift.toExponential(1)})`);
    console.log(`  describe  lignes JS (actuel) ${fmt(tRows)} | colonnes JS ${fmt(tTyped)} | Rust/WASM ${fmt(tWasm)}`);
    console.log(`  outliers  lignes JS (actuel) ${fmt(tOutRows)} | Rust/WASM ${fmt(tOutWasm)}`);
  }
}

void main();
