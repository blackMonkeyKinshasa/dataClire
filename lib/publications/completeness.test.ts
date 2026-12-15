import assert from "node:assert/strict";
import test from "node:test";
import { computeCompleteness, isFilled, PUBLIC_MIN_COMPLETENESS } from "./completeness";

test("cellule vide : absente, espaces, ou code manquant déclaré", () => {
  const missing = new Set(["99"]);
  assert.equal(isFilled(null, missing), false);
  assert.equal(isFilled("  ", missing), false);
  assert.equal(isFilled(99, missing), false);
  assert.equal(isFilled(" 99 ", missing), false);
  assert.equal(isFilled(0, missing), true);
  assert.equal(isFilled("non", missing), true);
});

test("complétude globale et par colonne", () => {
  const rows = [
    ["1", "12.5", ""],
    ["2", "99", "oui"],
    ["3", "11", "non"],
    ["4", "", "oui"],
  ];
  const result = computeCompleteness(["id", "poids", "consent"], rows.length, (r, c) => rows[r][c], { poids: ["99"] });
  assert.deepEqual(result.byColumn, { id: 100, poids: 50, consent: 75 });
  assert.equal(result.overall, 75);
  assert.equal(result.rows, 4);
  assert.equal(result.columns, 3);
});

test("arrondi vers le bas : 89,99 % ne passe pas le seuil public", () => {
  // 8999 cellules remplies sur 10000.
  const result = computeCompleteness(["v"], 10000, (r) => (r < 8999 ? "x" : ""), {});
  assert.equal(result.overall, 89.99);
  assert.ok(result.overall < PUBLIC_MIN_COMPLETENESS);
});

test("table vide : 0 %", () => {
  assert.equal(computeCompleteness(["v"], 0, () => "x", {}).overall, 0);
  assert.equal(computeCompleteness([], 5, () => "x", {}).overall, 0);
});
