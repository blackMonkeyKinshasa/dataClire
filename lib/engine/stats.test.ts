import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { completeness, describeNumeric, histogramBins, mean, quantile, std } from "@/lib/engine/stats";
import type { CodebookVariable, DataRow } from "@/types";

describe("stats", () => {
  it("calcule moyenne, médiane et écart-type", () => {
    const values = [2, 4, 4, 4, 5, 5, 7, 9];
    assert.equal(mean(values), 5);
    assert.equal(quantile(values, 0.5), 4.5);
    assert.ok(std(values) !== null);
    assert.ok(Math.abs((std(values) ?? 0) - 2.138) < 0.01);
  });

  it("mesure la complétude en tenant compte des sentinelles", () => {
    const variable: CodebookVariable = {
      name: "score",
      label: "Score",
      type: "numeric",
      role: "Outcome",
      missingValues: [-99],
    };
    const rows: DataRow[] = [
      { _id: 1, _anomalies: [], _flags: [], score: 3 },
      { _id: 2, _anomalies: [], _flags: [], score: -99 },
      { _id: 3, _anomalies: [], _flags: [], score: null },
      { _id: 4, _anomalies: [], _flags: [], score: 5 },
    ];
    assert.equal(completeness(rows, variable), 50);
    // describeNumeric traite les nombres bruts (sentinelles incluses) ;
    // la complétude filtre les sentinelles via le codebook.
    const desc = describeNumeric(rows, "score");
    assert.equal(desc.n, 3);
    assert.equal(desc.missing, 1);
  });
});

describe("stats — gros volumes", () => {
  it("décrit et ventile 300 000 valeurs sans débordement de pile", () => {
    const rows: DataRow[] = Array.from({ length: 300_000 }, (_, index) => ({
      _id: index + 1,
      _anomalies: [],
      _flags: [],
      score: index % 1000,
    }));
    const desc = describeNumeric(rows, "score");
    assert.equal(desc.min, 0);
    assert.equal(desc.max, 999);
    assert.equal(desc.n, 300_000);
    const bins = histogramBins(rows, "score");
    assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 300_000);
  });
});
