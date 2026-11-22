import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { suggestImputations } from "@/lib/engine/impute";
import { tableToCsvParts, toCsv } from "@/lib/engine/parse";
import {
  allIndices,
  cleanFromRows,
  cleanRowCount,
  compliantIndices,
  countRowsWithMessage,
  isAlertAt,
  listAt,
  materializeRow,
} from "@/lib/engine/result";
import { completeness, crosstab, describeNumeric, frequencyTable, histogramBins } from "@/lib/engine/stats";
import { applyPipeline, defaultRulesFromCodebook } from "@/lib/engine/wrangle";
import type { CodebookVariable, DataRow } from "@/types";

const codebook: CodebookVariable[] = [
  { name: "subject_id", label: "Id", type: "id", role: "ID", missingValues: [] },
  { name: "age", label: "Âge", type: "numeric", role: "Demographic", min: 0, max: 120, missingValues: [-99] },
  { name: "groupe", label: "Groupe", type: "categorical", role: "Experimental", missingValues: [] },
  { name: "note", label: "Note", type: "text", role: "Other", missingValues: [] },
];

function dataset(): DataRow[] {
  return Array.from({ length: 400 }, (_, index) => ({
    _id: index + 1,
    _anomalies: [],
    _flags: [],
    subject_id: index % 37 === 0 ? null : `P${index}`,
    age: index % 23 === 0 ? -99 : index % 41 === 0 ? 150 : 18 + (index % 60),
    groupe: index % 13 === 0 ? null : ["A", "B", "C"][index % 3],
    note: index % 9 === 0 ? '=cmd|" /C calc"' : `ok ${index}`,
  }));
}

describe("résultat colonnaire du pipeline", () => {
  const rows = applyPipeline(dataset(), codebook, defaultRulesFromCodebook(codebook));
  const clean = cleanFromRows(rows);

  it("reconstruit chaque ligne à l'identique (valeurs, _id, anomalies, marqueurs)", () => {
    assert.equal(clean.table.rowCount, rows.length);
    rows.forEach((row, index) => assert.deepEqual(materializeRow(clean, index), row));
  });

  it("précalcule les compteurs d'anomalies", () => {
    const anomalyRows = rows.filter((row) => row._anomalies.length > 0).length;
    assert.ok(anomalyRows > 0);
    assert.equal(clean.anomalyRows, anomalyRows);
    assert.equal(clean.anomalyTotal, rows.reduce((sum, row) => sum + row._anomalies.length, 0));
    assert.equal(cleanRowCount(clean), rows.length - anomalyRows);
    assert.equal(compliantIndices(clean).length, rows.length - anomalyRows);
    assert.equal(
      countRowsWithMessage(clean.anomalies, (message) => message.includes("subject_id")),
      rows.filter((row) => row._anomalies.some((message) => message.includes("subject_id"))).length,
    );
    assert.deepEqual(listAt(clean.anomalies, 0), rows[0]._anomalies);
    assert.equal(isAlertAt(clean, 0, "subject_id"), rows[0]._anomalies.some((m) => m.includes("subject_id")));
  });

  it("donne les mêmes statistiques depuis la table que depuis les lignes", () => {
    for (const variable of codebook) assert.equal(completeness(clean.table, variable), completeness(rows, variable));
    assert.deepEqual(describeNumeric(clean.table, "age"), describeNumeric(rows, "age"));
    assert.deepEqual(histogramBins(clean.table, "age"), histogramBins(rows, "age"));
    assert.deepEqual(frequencyTable(clean.table, "groupe"), frequencyTable(rows, "groupe"));
    assert.deepEqual(crosstab(clean.table, "groupe", "age"), crosstab(rows, "groupe", "age"));
  });

  it("exporte un CSV identique à PapaParse (échappement des formules compris)", () => {
    const columns = codebook.map((variable) => variable.name);
    const columnar = tableToCsvParts(clean.table, allIndices(clean), columns).join("");
    assert.equal(columnar, toCsv(rows, columns));
    assert.ok(columnar.includes(`"'=cmd|"" /C calc"""`));
  });

  it("estime les manquants à l'identique depuis la table", () => {
    const strip = (list: ReturnType<typeof suggestImputations>) =>
      list.map(({ rowId, column, value, source }) => ({ rowId, column, value, source }));
    assert.deepEqual(strip(suggestImputations(clean.table, codebook)), strip(suggestImputations(rows, codebook)));
  });
});
