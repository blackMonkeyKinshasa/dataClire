import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addRegroup, distinctValues, regroupPatchesOf, suggestGroups } from "@/lib/engine/recode";
import { tableFromRows } from "@/lib/engine/table";
import { applyCellPatches } from "@/lib/engine/wrangle";
import type { DataRow } from "@/types";

const rows: DataRow[] = ["Féminin", "Feminin", "F", "femme", "Masculin", "", "Féminin", "FÉMININ "].map(
  (sexe, index) => ({ _id: index + 1, _anomalies: [], _flags: [], sexe }),
);

describe("regrouper des réponses", () => {
  it("compte les réponses distinctes, sans les cases vides", () => {
    const values = distinctValues(tableFromRows(rows), "sexe");
    assert.deepEqual(values[0], { value: "Féminin", count: 2 });
    assert.equal(values.length, 6);
    assert.ok(!values.some((item) => item.value === ""));
  });

  it("propose de réunir ce qui ne diffère que par accents, majuscules ou espaces", () => {
    const groups = suggestGroups(distinctValues(tableFromRows(rows), "sexe"));
    assert.deepEqual(groups, [{ target: "Féminin", members: ["Féminin", "Feminin", "FÉMININ "] }]);
  });

  it("crée des corrections appliquées par le pipeline ; un nouveau regroupement remplace l'ancien", () => {
    let patches = addRegroup([], "sexe", ["Feminin", "F", "femme", "Féminin"], "Féminin");
    assert.equal(patches.length, 3); // la cible elle-même n'est pas une correction
    patches = addRegroup(patches, "sexe", ["F"], "Femme");
    assert.equal(regroupPatchesOf(patches, "sexe").length, 3);
    const out = applyCellPatches(rows.map((row) => ({ ...row })), patches).map((row) => row.sexe);
    assert.deepEqual(out, ["Féminin", "Féminin", "Femme", "Féminin", "Masculin", "", "Féminin", "FÉMININ "]);
  });
});
