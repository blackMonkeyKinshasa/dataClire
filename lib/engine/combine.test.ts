import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { combineColumns, combinePreview } from "@/lib/engine/combine";
import { tableFromRows, tableToRows } from "@/lib/engine/table";
import type { DataRow } from "@/types";

function row(id: number, values: Record<string, string | number | null>): DataRow {
  return { _id: id, _anomalies: [], _flags: [], ...values };
}

const table = tableFromRows([
  row(1, { poids_kg: 7.2, poids_2: null }),
  row(2, { poids_kg: null, poids_2: 8.1 }),
  row(3, { poids_kg: "", poids_2: "  " }),
  row(4, { poids_kg: 9, poids_2: 9.4 }),
  row(5, { poids_kg: 6.5, poids_2: 6.5 }),
]);

describe("réunir des colonnes", () => {
  it("prend la première valeur remplie ; aperçu des lignes vides et des conflits", () => {
    const stats = combinePreview(table, ["poids_kg", "poids_2"]);
    assert.deepEqual(stats, { filled: 4, empty: 1, conflicts: 1, examples: [{ id: 4, values: ["9", "9.4"] }] });
    const out = tableToRows(combineColumns(table, ["poids_kg", "poids_2"], "poids"));
    assert.deepEqual(out.map((r) => r.poids), [7.2, 8.1, null, 9, 6.5]);
    // l'ordre choisi compte
    const reversed = tableToRows(combineColumns(table, ["poids_2", "poids_kg"], "poids"));
    assert.equal(reversed[3].poids, 9.4);
  });

  it("projet : colonne ajoutée et documentée ; colonnes d'origine supprimées sur demande", async () => {
    const { createSampleProject } = await import("@/lib/sample-data");
    const { combineProjectColumns } = await import("@/lib/store/app-store");
    const project = createSampleProject();
    const [a, b] = project.codebook.filter((variable) => variable.type === "numeric").map((variable) => variable.name);
    const kept = combineProjectColumns(project, [a, b], "reunie", false).project;
    assert.ok(kept.codebook.some((variable) => variable.name === "reunie"));
    assert.ok(kept.raw.names.includes(a) && kept.raw.names.includes(b));
    assert.equal(kept.auditLog[0].action, "Réunion de colonnes");

    const dropped = combineProjectColumns(project, [a, b], "reunie", true).project;
    assert.ok(!dropped.raw.names.includes(a) && !dropped.raw.names.includes(b));
    assert.ok(!dropped.codebook.some((variable) => variable.name === a || variable.name === b));
    assert.ok(dropped.raw.names.includes("reunie"));
    assert.throws(() => combineProjectColumns(project, [a, b], a, false), /existe déjà/);
  });
});
