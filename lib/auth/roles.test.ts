import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ORG_ROLES, can, canSeeAnomaliesOf, canSeeSubmission, permissionsOf, roleLabel, visibleAnomalies } from "@/lib/auth/roles";

describe("rôles d'organisation", () => {
  it("investigateur : accès total", () => {
    assert.equal(permissionsOf("investigateur").length, 8);
  });

  it("contrôleur : voit tout, ne modifie rien, ne télécharge que les rapports d'anomalies", () => {
    assert.ok(can("controleur", "data.view"));
    assert.ok(!can("controleur", "data.edit"));
    assert.ok(!can("controleur", "data.download"));
    assert.ok(can("controleur", "anomalies.download"));
    assert.ok(canSeeAnomaliesOf({ userId: "c", role: "controleur" }, "e9"));
  });

  it("superviseur : seulement les rapports d'anomalies de ses enquêteurs", () => {
    const viewer = { userId: "s", role: "superviseur" as const, supervised: ["e1", "e2"] };
    assert.ok(!canSeeSubmission(viewer));
    assert.ok(can("superviseur", "anomalies.download"));
    assert.ok(canSeeAnomaliesOf(viewer, "e1"));
    assert.ok(!canSeeAnomaliesOf(viewer, "e3"));
    const items = [{ enumeratorId: "e1" }, { enumeratorId: "e3" }, { enumeratorId: "e2" }];
    assert.deepEqual(visibleAnomalies(viewer, items), [{ enumeratorId: "e1" }, { enumeratorId: "e2" }]);
  });

  it("enquêteur : saisie seulement, ne voit aucune donnée (même la sienne)", () => {
    const viewer = { userId: "e1", role: "enqueteur" as const };
    assert.deepEqual(permissionsOf("enqueteur"), ["collect.submit"]);
    assert.ok(!canSeeSubmission(viewer));
    assert.ok(!canSeeAnomaliesOf(viewer, "e1"));
  });

  it("pas de rôle : rien", () => {
    assert.ok(!can(null, "collect.submit"));
    for (const role of ORG_ROLES) assert.ok(roleLabel(role));
  });
});
