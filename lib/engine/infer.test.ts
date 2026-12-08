import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferCodebook } from "@/lib/engine/infer";
import type { DataRow } from "@/types";

function rowsOf(columns: Record<string, Array<string | number | boolean | null>>): DataRow[] {
  const length = Object.values(columns)[0].length;
  return Array.from({ length }, (_, index) => {
    const row: DataRow = { _id: index + 1, _anomalies: [], _flags: [] };
    for (const [name, values] of Object.entries(columns)) row[name] = values[index];
    return row;
  });
}

const byName = (rows: DataRow[]) =>
  new Map(inferCodebook(rows).map((variable) => [variable.name, variable]));

describe("inférence du dictionnaire", () => {
  it("ne prend pas « valid », « width » ou « paid » pour des identifiants", () => {
    const n = 20;
    const vars = byName(
      rowsOf({
        subject_id: Array.from({ length: n }, (_, i) => `P${i}`),
        valid: Array.from({ length: n }, (_, i) => i % 2),
        width: Array.from({ length: n }, (_, i) => 10 + i * 1.3),
        paid: Array.from({ length: n }, (_, i) => 100 + i * 7),
      }),
    );
    assert.equal(vars.get("subject_id")?.type, "id");
    assert.equal(vars.get("subject_id")?.role, "ID");
    assert.notEqual(vars.get("valid")?.type, "id");
    assert.notEqual(vars.get("width")?.role, "ID");
    assert.equal(vars.get("paid")?.type, "numeric");
  });

  it("ne classe pas « village » ou « average » en démographie", () => {
    const vars = byName(rowsOf({ village: ["A", "B", "A"], average: [1.5, 2.5, 3.5], age: [20, 30, 40] }));
    assert.equal(vars.get("village")?.role, "Other");
    assert.equal(vars.get("average")?.role, "Other");
    assert.equal(vars.get("age")?.role, "Demographic");
  });

  it("garde un âge de 99 ans mais repère 99 comme code manquant d'une échelle 1–5", () => {
    const ages = [18, 25, 33, 41, 52, 60, 67, 74, 81, 88, 95, 99, 45, 38];
    const likert = [1, 2, 3, 4, 5, 3, 2, 4, 99, 5, 1, 3, 99, 2];
    const vars = byName(rowsOf({ age_years: ages, satisfaction: likert }));
    assert.deepEqual(vars.get("age_years")?.missingValues, []);
    assert.deepEqual(vars.get("satisfaction")?.missingValues, [99]);
  });

  it("repère les codes négatifs dans une variable positive", () => {
    const income = [1200, 800, -99, 1500, 950, 2100, 1300, 700, -99, 1800];
    assert.deepEqual(byName(rowsOf({ income })).get("income")?.missingValues, [-99]);
  });
});
