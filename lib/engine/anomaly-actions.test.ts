import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { anomaliesByRule, anomalyActions, ruleForAnomaly } from "@/lib/engine/anomaly-actions";
import { cleanFromRows } from "@/lib/engine/result";
import { tableFromRows } from "@/lib/engine/table";
import { applyPipelineToTable } from "@/lib/engine/wrangle";
import { createSampleProject } from "@/lib/sample-data";
import { setLocale } from "@/lib/i18n";
import type { CleaningRule, DataRow } from "@/types";

const run = (rows: DataRow[], rules: CleaningRule[]) =>
  cleanFromRows(applyPipelineToTable(tableFromRows(rows), { codebook: [], rules }));

describe("traiter un type d'anomalie depuis la Matrice", () => {
  for (const locale of ["fr", "en"] as const) {
    it(`chaque message du projet démo retrouve sa règle (${locale})`, () => {
      setLocale(locale);
      const project = createSampleProject();
      const clean = cleanFromRows(applyPipelineToTable(project.raw, project));
      assert.ok(clean.anomalies.dict.length > 3);
      for (const message of clean.anomalies.dict) {
        assert.ok(ruleForAnomaly(project.rules, message), `sans règle : ${message}`);
      }
    });
  }

  it("âge, champ obligatoire, z-score OMS : bonne règle, bonnes actions", () => {
    setLocale("fr");
    const rules: CleaningRule[] = [
      { id: "age", name: "Âge hors population cible [6 ; 59] mois (age_mois)", kind: "range", targetVar: "age_mois", params: { min: 6, max: 59 }, action: "flag", active: true },
      { id: "age2", name: "Âge", kind: "range", targetVar: "age_mois", params: { min: 0, max: 100 }, action: "flag", active: true },
      { id: "id", name: "Champ obligatoire (child_id)", kind: "required", targetVar: "child_id", params: {}, action: "flag", active: true },
      { id: "haz", name: "HAZ hors [-6 ; 6]", kind: "who_flag", targetVar: "haz", params: { index: "haz" }, action: "flag", active: true },
    ] as CleaningRule[];
    const clean = run(
      [
        { _id: 1, _anomalies: [], _flags: [], age_mois: 4, child_id: "A", haz: 0 },
        { _id: 2, _anomalies: [], _flags: [], age_mois: 24, child_id: "", haz: 19.6 },
      ],
      rules,
    );
    const ids = clean.anomalies.dict.map((message) => ruleForAnomaly(rules, message)?.id).sort();
    assert.deepEqual(ids, ["age", "haz", "id"]);
    const summary = clean.anomalies.dict.map((message) => ({ message, count: 1 }));
    assert.equal(anomaliesByRule(rules, summary).get("age")?.count, 1);
    assert.deepEqual(anomalyActions(rules[0]), ["drop"]);
    assert.deepEqual(anomalyActions(rules[3]), ["recode_missing", "drop"]);
    assert.deepEqual(anomalyActions({ ...rules[0], targetVar: "taille_cm" }), ["recode_missing", "drop"]);
    assert.deepEqual(anomalyActions(rules[2]), ["drop"]);
    // Une règle déjà réglée sur « Exclure » ne produit plus de message à relier.
    assert.equal(ruleForAnomaly([{ ...rules[2], action: "drop" }], "Champ obligatoire (child_id): child_id manquant"), undefined);
  });
});
