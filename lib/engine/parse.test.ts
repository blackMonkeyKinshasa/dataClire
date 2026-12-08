import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";
import {
  checkImportFile,
  coerceValue,
  matrixToTable,
  normalizeHeaders,
  readWorkbookMatrix,
  toCsv,
} from "@/lib/engine/parse";
import { tableToRows } from "@/lib/engine/table";

describe("import — intégrité des données", () => {
  it("rend les en-têtes uniques et neutralise les noms dangereux", () => {
    assert.deepEqual(normalizeHeaders(["Âge", "âge", "_id", "id", "__proto__", ""]), [
      "âge",
      "âge_2",
      "id",
      "id_2",
      "proto",
      "var_6",
    ]);
  });

  it("garde les codes à zéros de tête et les très longs nombres en texte", () => {
    assert.equal(coerceValue("007"), "007");
    assert.equal(coerceValue("00243812345678"), "00243812345678");
    assert.equal(coerceValue("356938035643809123"), "356938035643809123");
    assert.equal(coerceValue("0"), 0);
    assert.equal(coerceValue("0,5"), 0.5);
    assert.equal(coerceValue("-12.25"), -12.25);
    assert.equal(coerceValue("Oui"), true);
    assert.equal(coerceValue(" NA "), null);
    assert.equal(coerceValue(new Date(2025, 2, 9)), "2025-03-09");
  });

  it("construit une table colonnaire depuis une matrice", () => {
    const table = matrixToTable(["Code", "Score"], [
      ["001", "12"],
      ["002", "n/a"],
    ]);
    assert.deepEqual(table.names, ["code", "score"]);
    assert.deepEqual(
      tableToRows(table).map((row) => [row.code, row.score]),
      [
        ["001", 12],
        ["002", "n/a"],
      ],
    );
  });

  it("protège l'export CSV contre l'injection de formules", () => {
    const csv = toCsv([{ _id: 1, _anomalies: [], _flags: [], a: '=HYPERLINK("x")', b: -3 }], ["a", "b"]);
    assert.ok(csv.includes("'=HYPERLINK"));
    assert.ok(csv.trim().endsWith(",-3"));
  });

  it("plafonne la lecture Excel et donne le vrai nombre de lignes", () => {
    const aoa = [["id", "valeur"], ...Array.from({ length: 50 }, (_, index) => [index + 1, index * 2])];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), "data");
    const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    const read = readWorkbookMatrix(buffer, 10);
    assert.equal(read.body.length, 10);
    assert.equal(read.totalRows, 50);
  });

  it("refuse avant lecture les formats et tailles non pris en charge", () => {
    assert.equal(checkImportFile({ name: "virus.exe", size: 10 }).ok, false);
    assert.equal(checkImportFile({ name: "data.csv", size: 0 }).ok, false);
    assert.equal(checkImportFile({ name: "data.csv", size: 2 * 1024 ** 3 }).ok, false);
    assert.equal(checkImportFile({ name: "Data.XLSX", size: 2048 }).ok, true);
  });
});
