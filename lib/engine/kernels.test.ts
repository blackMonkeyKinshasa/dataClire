import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { setNumericBackend } from "@/lib/engine/kernels";
import { describeNumeric } from "@/lib/engine/stats";
import { instantiateKernels } from "@/lib/engine/wasm-kernels";
import { detectOutliers } from "@/lib/engine/wrangle";
import type { DataRow } from "@/types";

const WASM = join(process.cwd(), "public", "engine", "dataclira_core.wasm");

function dataset(size: number): DataRow[] {
  let seed = 7;
  const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
  return Array.from({ length: size }, (_, index) => ({
    _id: index + 1,
    _anomalies: [],
    _flags: [],
    x: index % 53 === 0 ? null : index % 211 === 0 ? "texte" : Math.round(random() * 10_000) / 10 + (index % 400 === 0 ? 9_000 : 0),
  }));
}

describe("noyaux Rust/WASM — parité avec le JS", { skip: !existsSync(WASM) && "wasm absent (npm run wasm:build)" }, () => {
  it("statistiques descriptives et aberrants identiques", async () => {
    const rows = dataset(20_000);
    setNumericBackend(null);
    const jsDescribe = describeNumeric(rows, "x");
    const jsIqr = detectOutliers(rows, "x", "iqr", 1.5);
    const jsZ = detectOutliers(rows, "x", "zscore", 1.5, 2.5);

    setNumericBackend(await instantiateKernels(readFileSync(WASM)));
    try {
      const wasmDescribe = describeNumeric(rows, "x");
      for (const key of ["n", "missing", "min", "max", "q1", "median", "q3"] as const) {
        assert.equal(wasmDescribe[key], jsDescribe[key], key);
      }
      assert.ok(Math.abs((wasmDescribe.mean ?? 0) - (jsDescribe.mean ?? 0)) < 1e-9);
      assert.ok(Math.abs((wasmDescribe.sd ?? 0) - (jsDescribe.sd ?? 0)) < 1e-9);
      assert.deepEqual([...detectOutliers(rows, "x", "iqr", 1.5)].sort(), [...jsIqr].sort());
      assert.deepEqual([...detectOutliers(rows, "x", "zscore", 1.5, 2.5)].sort(), [...jsZ].sort());
      assert.ok(jsIqr.size > 0);
    } finally {
      setNumericBackend(null);
    }
  });
});
