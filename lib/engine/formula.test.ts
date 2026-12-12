import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkFormula,
  evaluateFormula,
  formulaColumns,
  parseFormula,
  renameFormulaColumns,
  usesGroupFunctions,
} from "@/lib/engine/formula";
import { applyDerived } from "@/lib/engine/panel";
import type { DataRow } from "@/types";

function row(id: number, values: Record<string, string | number | boolean | null>): DataRow {
  return { _id: id, _anomalies: [], _flags: [], ...values };
}

const visits: DataRow[] = [
  row(1, { child: "A", visit: 2, poids: 7.2, date: "2024-01-08", pb: 112, oed: "non" }),
  row(2, { child: "A", visit: 1, poids: 7.0, date: "2024-01-01", pb: 110, oed: "oui" }),
  row(3, { child: "B", visit: 1, poids: 9.0, date: "2024-02-01", pb: 121, oed: null }),
  row(4, { child: "A", visit: 3, poids: null, date: "2024-01-15", pb: 118, oed: "non" }),
  row(5, { child: "B", visit: 2, poids: 9.5, date: "2024-02-15", pb: 128, oed: "non" }),
];

describe("formules libres : analyse", () => {
  it("respecte la priorité des opérateurs", () => {
    assert.deepEqual(evaluateFormula("1 + 2 * 3 ^ 2", [row(1, {})]), [19]);
    assert.deepEqual(evaluateFormula("-2 ^ 2", [row(1, {})]), [-4]);
    assert.deepEqual(evaluateFormula("(1 + 2) * 3 > 8 and not 0", [row(1, {})]), [1]);
  });

  it("refuse une formule mal écrite avec la position", () => {
    assert.match(checkFormula("poids * ", ["poids"]) ?? "", /incomplète|Incomplete/);
    assert.match(checkFormula("foo(poids)", ["poids"]) ?? "", /inconnue|Unknown/);
    assert.match(checkFormula("poid * 2", ["poids"]) ?? "", /poid/);
    assert.match(checkFormula("if(pb, 1)", ["pb"]) ?? "", /3/);
    assert.equal(checkFormula("`poids kg` * 1000", ["poids kg"]), null);
  });

  it("liste les colonnes et repère les fonctions de groupe", () => {
    const node = parseFormula("if(pb < 115 or oed == \"oui\", 1, 0) + lag(poids)");
    assert.deepEqual(formulaColumns(node), ["pb", "oed", "poids"]);
    assert.equal(usesGroupFunctions(node), true);
    assert.equal(usesGroupFunctions(parseFormula("abs(poids)")), false);
  });

  it("renomme les colonnes d'une formule", () => {
    const renamed = renameFormulaColumns("if(pb < 115, poids * 1000, NA)", new Map([["pb", "muac"], ["poids", "poids kg"]]));
    assert.equal(renamed, 'if(muac < 115, `poids kg` * 1000, NA)');
    assert.equal(renameFormulaColumns("a - (b - c)", new Map([["c", "d"]])), "a - (b - d)");
  });
});

describe("formules libres : calcul ligne à ligne", () => {
  it("arithmétique, conditions et valeurs manquantes", () => {
    assert.deepEqual(evaluateFormula("poids * 1000", visits), [7200, 7000, 9000, null, 9500]);
    assert.deepEqual(evaluateFormula('if(pb < 115 or oed == "oui", "MAS", "non")', visits), ["MAS", "MAS", "non", "non", "non"]);
    assert.deepEqual(evaluateFormula("missing(poids)", visits), [0, 0, 0, 1, 0]);
    assert.deepEqual(evaluateFormula("coalesce(poids, 0)", visits), [7.2, 7, 9, 0, 9.5]);
    assert.deepEqual(evaluateFormula("round(poids / 3, 2)", visits), [2.4, 2.33, 3, null, 3.17]);
    assert.deepEqual(evaluateFormula("max(pb, 120)", visits), [120, 120, 121, 120, 128]);
    // Comparaison avec un manquant → manquant ; FAUX et NA → FAUX
    assert.deepEqual(evaluateFormula("poids > 8", visits), [0, 0, 1, null, 1]);
    assert.deepEqual(evaluateFormula("poids > 8 and pb > 200", visits), [0, 0, 0, 0, 0]);
  });

  it("dates en jours, textes concaténés", () => {
    assert.deepEqual(evaluateFormula('date - todate("2024-01-01")', visits), [7, 0, 31, 14, 45]);
    assert.deepEqual(evaluateFormula('"enf_" + child', visits.slice(0, 2)), ["enf_A", "enf_A"]);
    assert.deepEqual(evaluateFormula('lower(" Perdu De Vue ") + upper(child)', visits.slice(0, 1)), [" perdu de vue A"]);
    assert.deepEqual(evaluateFormula('trim(lower(" Perdu De Vue "))', visits.slice(0, 1)), ["perdu de vue"]);
  });
});

describe("formules libres : par enfant (bysort id (visite))", () => {
  const groups = { idVar: "child", orderVar: "visit" };
  it("lag, lead, rank, first, last", () => {
    assert.deepEqual(evaluateFormula("poids - lag(poids)", visits, groups), [0.2, null, null, null, 0.5]);
    assert.deepEqual(evaluateFormula("lead(pb)", visits, groups), [118, 112, 128, null, null]);
    assert.deepEqual(evaluateFormula("rank()", visits, groups), [2, 1, 1, 3, 2]);
    assert.deepEqual(evaluateFormula("first(pb)", visits, groups), [110, 110, 121, 110, 121]);
    assert.deepEqual(evaluateFormula("last(pb)", visits, groups), [118, 118, 128, 118, 128]);
  });

  it("agrégats de groupe (egen)", () => {
    assert.deepEqual(evaluateFormula("group_count()", visits, groups), [3, 3, 2, 3, 2]);
    assert.deepEqual(evaluateFormula("group_max(poids)", visits, groups), [7.2, 7.2, 9.5, 7.2, 9.5]);
    assert.deepEqual(evaluateFormula("group_mean(pb)", visits, groups), [113.333333333, 113.333333333, 124.5, 113.333333333, 124.5]);
    assert.deepEqual(evaluateFormula("group_sum(oed == \"oui\")", visits, groups), [1, 1, 0, 1, 0]);
    // Durée de séjour : dernière date − première date
    assert.deepEqual(evaluateFormula("last(date) - first(date)", visits, groups), [14, 14, 14, 14, 14]);
  });

  it("s'intègre au pipeline des variables calculées", () => {
    const out = applyDerived(visits, [
      { id: "d1", name: "gain_g", label: "", kind: "formula", sourceVar: "", expression: "(poids - lag(poids)) * 1000", ...groups },
      { id: "d2", name: "gain_pos", label: "", kind: "formula", sourceVar: "", expression: "gain_g > 0" },
      { id: "d3", name: "bad", label: "", kind: "formula", sourceVar: "", expression: "poids *" },
    ]);
    assert.deepEqual(out.map((r) => r.gain_g), [200, null, null, null, 500]);
    assert.deepEqual(out.map((r) => r.gain_pos), [1, null, null, null, 1]);
    assert.deepEqual(out.map((r) => r.bad), [null, null, null, null, null]);
  });
});
