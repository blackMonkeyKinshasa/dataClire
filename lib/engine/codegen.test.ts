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

describe("codegen · z-scores méthode zscore06", () => {
  it("Stata : rappelle la commande zscore06 et le recodage des 99", () => {
    const anthro: CodebookVariable[] = [
      { name: "sexe", label: "Sexe", type: "categorical", role: "Demographic", missingValues: [] },
      { name: "age_jours", label: "Âge (jours)", type: "numeric", role: "Demographic", missingValues: [] },
      { name: "poids", label: "Poids", type: "numeric", role: "Anthropometry", missingValues: [] },
      { name: "taille", label: "Taille", type: "numeric", role: "Anthropometry", missingValues: [] },
    ];
    const derived = [
      {
        id: "z",
        name: "who_zscore",
        label: "Z",
        kind: "who_zscore" as const,
        sourceVar: "age_jours",
        sexVar: "sexe",
        ageVar: "age_jours",
        ageUnit: "days" as const,
        weightVar: "poids",
        heightVar: "taille",
        zscoreMethod: "zscore06" as const,
      },
    ];
    const stata = generateScript([], anthro, "stata", derived, []);
    assert.match(stata, /\* zscore06, a\(age_mois_z06\) s\(sexe\) h\(taille\) w\(poids\) male\(1\) female\(2\)/);
    assert.match(stata, /gen age_mois_z06 = age_jours \/ 30\.4375/);
    assert.match(stata, /replace whz06 = \. if whz06 == 99/);
    const r = generateScript([], anthro, "r", derived, []);
    assert.match(r, /# +ssc install zscore06/);
  });
});

describe("codegen · colonnes décochées « Dans l'export »", () => {
  it("les quatre langages retirent la colonne avant d'enregistrer la base propre", () => {
    const codebook: CodebookVariable[] = [
      { name: "id", label: "ID", type: "id", role: "ID", missingValues: [] },
      { name: "note_interne", label: "Note", type: "text", role: "Other", missingValues: [], exported: false },
    ];
    const patterns = {
      r: /select\(-any_of\(c\("note_interne"\)\)\)\n[\s\S]*write_csv/,
      python: /df = df\.drop\(columns=\["note_interne"\], errors="ignore"\)\n[\s\S]*to_csv/,
      stata: /drop note_interne\n[\s\S]*save "data_cleaned\.dta"/,
      spss: /DELETE VARIABLES note_interne\.\n[\s\S]*SAVE OUTFILE/,
    } as const;
    for (const [lang, pattern] of Object.entries(patterns)) {
      assert.match(generateScript([], codebook, lang as keyof typeof patterns, [], []), pattern, lang);
    }
    // Rien de retiré quand tout est coché.
    assert.doesNotMatch(generateScript([], [codebook[0]], "stata", [], []), /^drop /m);
  });
});
