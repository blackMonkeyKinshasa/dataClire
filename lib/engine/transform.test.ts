import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateScript } from "@/lib/engine/codegen";
import { applyTransforms, newTransform, previewTransform, suggestUnitFixes } from "@/lib/engine/transform";
import { tableFromRows } from "@/lib/engine/table";
import { applyPipeline } from "@/lib/engine/wrangle";
import { setLocale } from "@/lib/i18n";
import type { CodebookVariable, DataRow } from "@/types";

setLocale("fr");
const row = (id: number, values: Record<string, string | number | null>): DataRow => ({ _id: id, _anomalies: [], _flags: [], ...values });
const rows = () => [row(1, { poids_kg: 11900 }), row(2, { poids_kg: 9.4 }), row(3, { poids_kg: "13600" }), row(4, { poids_kg: null })];
const grams = newTransform({ variable: "poids_kg", op: "divide", value: 1000, when: { op: "gt", value: 100 }, note: "grammes → kg" });

describe("transformer une colonne", () => {
  it("÷ 1000 seulement au-dessus de 100, sans bruit flottant ; vides et textes intacts", () => {
    const out = applyTransforms(rows(), [grams]);
    assert.deepEqual(out.map((item) => item.poids_kg), [11.9, 9.4, 13.6, null]);
    const all = applyTransforms([row(1, { t: 1.234 }), row(2, { t: "abc" })], [newTransform({ variable: "t", op: "round", value: 1 })]);
    assert.deepEqual(all.map((item) => item.t), [1.2, "abc"]);
  });

  it("aperçu et suggestion d'unité sur les données brutes", () => {
    const table = tableFromRows(rows());
    const preview = previewTransform(table, grams);
    assert.equal(preview.changed, 2);
    assert.deepEqual(preview.examples[0], { before: 11900, after: 11.9 });
    const codebook = [{ name: "poids_kg", label: "Poids", type: "numeric", missingValues: [] }] as unknown as CodebookVariable[];
    const [suggestion] = suggestUnitFixes(table, codebook);
    assert.equal(suggestion.count, 2);
    assert.equal(suggestion.transform.op, "divide");
  });

  it("pipeline : transformation puis correction (la correction manuelle garde le dernier mot)", () => {
    const patch = { id: "p", matchVar: "_id", matchValue: "1", setVar: "poids_kg", setValue: "12.1" };
    const out = applyPipeline(rows(), [], [], [], [patch], [grams]);
    assert.deepEqual(out.map((item) => item.poids_kg), [12.1, 9.4, 13.6, null]);
  });

  it("scripts R / Python / Stata / SPSS", () => {
    const codebook = [{ name: "poids_kg", label: "Poids", type: "numeric", missingValues: [] }] as unknown as CodebookVariable[];
    const script = (lang: "r" | "python" | "stata" | "spss") =>
      generateScript([], codebook, lang, [], [], { sourceColumns: ["poids_kg"], stamp: "2026-01-01", transforms: [grams] });
    assert.match(script("r"), /mutate\(poids_kg = ifelse\(!is\.na\(poids_kg\) & poids_kg > 100, poids_kg \/ 1000, poids_kg\)\)/);
    assert.match(script("python"), /df\.loc\[df\["poids_kg"\] > 100, "poids_kg"\] = df\["poids_kg"\] \/ 1000/);
    assert.match(script("stata"), /replace poids_kg = poids_kg \/ 1000 if poids_kg > 100 & !missing\(poids_kg\)/);
    assert.match(script("spss"), /IF \(poids_kg > 100\) poids_kg = poids_kg \/ 1000\./);
  });
});
