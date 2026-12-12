import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { guessJoinKeys, joinTables, previewJoin } from "@/lib/engine/join";
import { tableFromRows, tableToRows } from "@/lib/engine/table";
import type { DataRow } from "@/types";

function row(id: number, values: Record<string, string | number | boolean | null>): DataRow {
  return { _id: id, _anomalies: [], _flags: [], ...values };
}

// Base principale : visites (plusieurs lignes par enfant)
const visits = tableFromRows([
  row(11, { child: "A1", visit: 1, poids: 7.0, sexe: null }),
  row(12, { child: "A1", visit: 2, poids: 7.3, sexe: "F" }),
  row(13, { child: "B2", visit: 1, poids: 9.1, sexe: null }),
  row(14, { child: "C3", visit: 1, poids: 8.4, sexe: "M" }),
  row(15, { child: null, visit: 1, poids: 6.9, sexe: null }),
]);
// Base liée : une ligne par enfant (données socio)
const socio = tableFromRows([
  row(1, { child_id: "A1", sexe: "F", zone: "Kenge", mere_age: 24 }),
  row(2, { child_id: " B2 ", sexe: "M", zone: "Popokabaka", mere_age: null }),
  row(3, { child_id: "D4", sexe: "F", zone: "Kenge", mere_age: 31 }),
  row(4, { child_id: "B2", sexe: "F", zone: "doublon", mere_age: 19 }),
]);

describe("fusion de bases (merge m:1)", () => {
  it("aperçu : lignes retrouvées, clés inutilisées, doublons", () => {
    const preview = previewJoin(visits, socio, { leftKey: "child", rightKey: "child_id", how: "left", conflict: "fill" });
    assert.equal(preview.rowsBefore, 5);
    assert.equal(preview.rowsAfter, 5);
    assert.equal(preview.matchedRows, 3);
    assert.equal(preview.unmatchedRows, 2);
    assert.equal(preview.missingKeys, 1);
    assert.equal(preview.unusedKeys, 1); // D4
    assert.deepEqual(preview.duplicateKeys, ["B2"]);
    assert.deepEqual(preview.added, ["zone", "mere_age"]);
    assert.deepEqual(preview.conflicts, ["sexe"]);
  });

  it("left + fill : complète les cases vides, garde les _id", () => {
    const { table } = joinTables(visits, socio, { leftKey: "child", rightKey: "child_id", how: "left", conflict: "fill", indicator: "_merge" });
    const rows = tableToRows(table);
    assert.deepEqual(rows.map((r) => r._id), [11, 12, 13, 14, 15]);
    assert.deepEqual(rows.map((r) => r.sexe), ["F", "F", "M", "M", null]);
    assert.deepEqual(rows.map((r) => r.zone), ["Kenge", "Kenge", "Popokabaka", null, null]);
    assert.deepEqual(rows.map((r) => r._merge), [3, 3, 3, 1, 1]);
    assert.equal(table.names.includes("child_id"), false);
  });

  it("inner + replace : retire les lignes sans correspondance, la base liée gagne", () => {
    const { table } = joinTables(visits, socio, { leftKey: "child", rightKey: "child_id", how: "inner", conflict: "replace", columns: ["sexe"] });
    const rows = tableToRows(table);
    assert.deepEqual(rows.map((r) => r._id), [11, 12, 13]);
    assert.deepEqual(rows.map((r) => r.sexe), ["F", "F", "M"]);
    assert.deepEqual(table.names, ["child", "visit", "poids", "sexe"]);
  });

  it("suffix : la colonne liée est ajoutée sous un autre nom", () => {
    const { table, preview } = joinTables(visits, socio, { leftKey: "child", rightKey: "child_id", how: "left", conflict: "suffix", columns: ["sexe"] });
    assert.deepEqual(preview.added, ["sexe_2"]);
    const rows = tableToRows(table);
    assert.deepEqual(rows.map((r) => r.sexe), [null, "F", null, "M", null]);
    assert.deepEqual(rows.map((r) => r.sexe_2), ["F", "F", "M", null, null]);
  });

  it("clés numériques et textes « 007 » / 7 se retrouvent", () => {
    const left = tableFromRows([row(1, { id: 7 }), row(2, { id: "8.0" })]);
    const right = tableFromRows([row(1, { id: "7", x: 1 }), row(2, { id: 8, x: 2 })]);
    const { table } = joinTables(left, right, { leftKey: "id", rightKey: "id", how: "left", conflict: "fill" });
    assert.deepEqual(tableToRows(table).map((r) => r.x), [1, 2]);
  });

  it("devine la clé commune", () => {
    assert.deepEqual(guessJoinKeys(["child_id", "poids"], ["zone", "child_id"]), { leftKey: "child_id", rightKey: "child_id" });
    assert.deepEqual(guessJoinKeys(["child", "id_enfant"], ["code_enfant", "zone"]), { leftKey: "id_enfant", rightKey: "code_enfant" });
  });
});

describe("fusion de bases : projet", () => {
  it("ajoute les colonnes, le dictionnaire, la trace et l'historique ; formule sur la colonne ajoutée", async () => {
    const { createSampleProject } = await import("@/lib/sample-data");
    const { mergeDataset, patchDerived } = await import("@/lib/store/app-store");
    const { applyPipelineToTable } = await import("@/lib/engine/wrangle");
    const project = createSampleProject();
    const ids = [...new Set(tableToRows(project.raw).map((r) => String(r.child_id)))];
    const admission = tableFromRows(
      ids.slice(0, -1).map((id, index) => row(index + 1, { child_id: id, zone_sante: index % 2 ? "Kenge" : "Popokabaka", poids_admission: 6 + index / 10 })),
    );
    const { project: merged, preview } = mergeDataset(project, admission, "admission.xlsx", {
      leftKey: "child_id",
      rightKey: "child_id",
      how: "inner",
      conflict: "fill",
    });
    assert.ok(preview.rowsAfter < preview.rowsBefore);
    assert.equal(merged.raw.rowCount, preview.rowsAfter);
    assert.equal(merged.dataset.rowCount, preview.rowsAfter);
    assert.deepEqual(merged.joins?.map((join) => [join.source, join.added]), [["admission.xlsx", ["zone_sante", "poids_admission"]]]);
    const zone = merged.codebook.find((variable) => variable.name === "zone_sante");
    assert.equal(zone?.type, "categorical");
    assert.ok(merged.auditLog.some((entry) => /Fusion de bases|Dataset merge/.test(entry.action)));
    // Les variables calculées restent en fin de dictionnaire.
    assert.ok(merged.codebook.findIndex((v) => v.name === "zone_sante") < merged.codebook.findIndex((v) => v.name === "whz"));

    const withFormula = patchDerived(merged, [
      ...(merged.derived ?? []),
      { id: "f", name: "gain_adm", label: "", kind: "formula", sourceVar: "", expression: "poids_kg - poids_admission" },
    ]);
    const rows = applyPipelineToTable(withFormula.raw, withFormula);
    assert.ok(rows.every((r) => r.gain_adm === null || typeof r.gain_adm === "number"));
    assert.ok(rows.some((r) => typeof r.gain_adm === "number"));
  });
});
