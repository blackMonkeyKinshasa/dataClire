import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateScript } from "@/lib/engine/codegen";
import { applyPipeline } from "@/lib/engine/wrangle";
import type { CleaningRule, CodebookVariable, DataRow } from "@/types";

const codebook: CodebookVariable[] = [
  {
    name: "income",
    label: "Revenu",
    type: "numeric",
    role: "Economic",
    missingValues: [-999],
  },
];

const sentinelRule: CleaningRule = {
  id: "s1",
  name: "Sentinelles revenu",
  kind: "sentinel",
  targetVar: "income",
  action: "recode_missing",
  params: { values: [-999] },
  active: true,
};

describe("codegen ↔ moteur (parité logique)", () => {
  it("le pipeline JS et le script généré décrivent la même règle sentinelle", () => {
    const raw: DataRow[] = [
      { _id: 1, _anomalies: [], _flags: [], income: -999 },
      { _id: 2, _anomalies: [], _flags: [], income: 1200 },
    ];
    const cleaned = applyPipeline(raw, codebook, [sentinelRule], [], []);
    assert.equal(cleaned[0].income, null);
    assert.equal(cleaned[1].income, 1200);

    for (const lang of ["r", "python", "stata", "spss"] as const) {
      const script = generateScript([sentinelRule], codebook, lang, [], []);
      assert.match(script, /income/);
      if (lang === "r") assert.match(script, /%in%/);
      if (lang === "python") assert.match(script, /\.replace\(/);
      if (lang === "stata") assert.match(script, /replace income/);
      if (lang === "spss") assert.match(script, /RECODE income/i);
    }
  });

  it("génère un script non vide avec header Open Science", () => {
    const script = generateScript([sentinelRule], codebook, "r", [], []);
    assert.match(script, /DataClira|Open Science|tidyverse/i);
    assert.match(script, /data_cleaned/);
  });
});
