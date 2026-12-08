import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cellById,
  dropColumns,
  getColumn,
  isColumnarTable,
  renameColumns,
  sliceTable,
  tableBytes,
  tableFromRows,
  tableToRows,
} from "@/lib/engine/table";
import { applyPipeline, applyPipelineToTable, defaultRulesFromCodebook } from "@/lib/engine/wrangle";
import type { CodebookVariable, DataRow } from "@/types";

function row(id: number, values: Record<string, string | number | boolean | null>): DataRow {
  return { _id: id, _anomalies: [], _flags: [], ...values };
}

/** Lignes sans les colonnes techniques, pour comparer les valeurs. */
function values(list: DataRow[]) {
  return list.map((item) => {
    const copy: Record<string, unknown> = { ...item };
    delete copy._anomalies;
    delete copy._flags;
    return copy;
  });
}

const rows = [
  row(1, { age: 34, sexe: "F", actif: true, note: null }),
  row(2, { age: -99, sexe: "M", actif: false, note: "RAS" }),
  row(5, { age: 41.5, sexe: "F", actif: null, note: "" }),
];

describe("table colonnaire", () => {
  it("aller-retour lignes → table → lignes sans perte (types, manquants, _id)", () => {
    const back = tableToRows(tableFromRows(rows));
    assert.deepEqual(values(back), values(rows));
  });

  it("supprime, renomme et tronque sans recopier les colonnes conservées", () => {
    const table = tableFromRows(rows);
    const dropped = dropColumns(table, new Set(["note"]));
    assert.deepEqual(dropped.names, ["age", "sexe", "actif"]);
    assert.equal(dropped.columns.age, table.columns.age);
    const renamed = renameColumns(table, new Map([["sexe", "sex"]]));
    assert.equal(renamed.columns.sex, table.columns.sexe);
    assert.equal(sliceTable(table, 2).rowCount, 2);
    assert.equal(cellById(table, 5, "age"), 41.5);
  });

  it("ignore les propriétés héritées (colonne « constructor » absente)", () => {
    const table = structuredClone(tableFromRows(rows));
    assert.equal(getColumn(table, "constructor"), undefined);
    assert.equal(cellById(table, 1, "toString"), undefined);
    assert.ok(isColumnarTable(table));
    assert.equal(isColumnarTable({ ...table, rowCount: 99 }), false);
  });

  it("reste sous 13 octets par cellule (objets JS : ~60 octets mesurés)", () => {
    const big = Array.from({ length: 5000 }, (_, index) =>
      row(index + 1, { score: index % 100, groupe: `G${index % 7}`, ok: index % 2 === 0 }),
    );
    const cells = big.length * 3;
    // 1 octet d'étiquette + 8 (nombre) ou 4 (code texte) + 8 octets d'_id par ligne.
    assert.ok(tableBytes(tableFromRows(big)) < cells * 13);
  });

  it("le pipeline donne le même résultat depuis la table ou depuis les lignes", () => {
    const codebook: CodebookVariable[] = [
      { name: "age", label: "Âge", type: "numeric", role: "Demographic", min: 0, max: 120, missingValues: [-99] },
      { name: "sexe", label: "Sexe", type: "categorical", role: "Demographic", missingValues: [] },
    ];
    const rules = defaultRulesFromCodebook(codebook);
    const plain = (list: DataRow[]) => list.map((item) => ({ ...item }));
    assert.deepEqual(
      plain(applyPipelineToTable(tableFromRows(rows), { codebook, rules })),
      plain(applyPipeline(rows, codebook, rules)),
    );
  });
});
