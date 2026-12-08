import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateScript } from "@/lib/engine/codegen";
import { applyPipeline, defaultRulesFromCodebook } from "@/lib/engine/wrangle";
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

  it("borne non bornée (null après sauvegarde JSON, ou ±Infinity) : aucun littéral invalide", () => {
    const withMaxOnly: CodebookVariable[] = [
      { name: "z", label: "Z", type: "numeric", role: "Outcome", max: 5, missingValues: [] },
    ];
    const live = defaultRulesFromCodebook(withMaxOnly); // min = -Infinity
    const reloaded = JSON.parse(JSON.stringify(live)) as CleaningRule[]; // min = null
    for (const rules of [live, reloaded]) {
      for (const lang of ["r", "python", "stata", "spss"] as const) {
        const script = generateScript(rules, withMaxOnly, lang);
        assert.doesNotMatch(script, /\bnull\b|Infinity|undefined|NaN/, `${lang} : ${script}`);
        assert.match(script, /> 5\)/);
      }
    }
  });

  it("R : chaque règle est reliée à la suivante par %>%", () => {
    const rules: CleaningRule[] = [
      sentinelRule,
      { ...sentinelRule, id: "r2", name: "Plage", kind: "range", params: { min: 0, max: 10 } },
      { ...sentinelRule, id: "r3", name: "Obligatoire", kind: "required", params: {} },
    ];
    const script = generateScript(rules, codebook, "r");
    const steps = script.split("\n").filter((line) => /^\s+(mutate|filter)\(/.test(line));
    assert.equal(steps.length, 3);
    // Toutes les étapes sauf la dernière du corps sont suivies de « %>% » ; la dernière l'est
    // aussi (avant set_variable_labels).
    for (const step of steps) assert.match(step, /%>%$/, step);
  });

  it("SPSS : les commentaires se terminent par un point", () => {
    const script = generateScript([sentinelRule], codebook, "spss");
    assert.match(script, /^\* Sentinelles revenu\.$/m);
  });

  it("génère un script non vide avec header Open Science", () => {
    const script = generateScript([sentinelRule], codebook, "r", [], []);
    assert.match(script, /DataClira|Open Science|tidyverse/i);
    assert.match(script, /data_cleaned/);
  });
});
