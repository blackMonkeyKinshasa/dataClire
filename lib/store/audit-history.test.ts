import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createSampleProject } from "@/lib/sample-data";
import { editProjectDetails, patchCodebook, patchRules, undoAuditEntry } from "@/lib/store/app-store";
import { changeSetFor, checkUndo, forgetRawSnapshots, recordAuditChanges } from "@/lib/store/audit-history";
import { describeChangeSet } from "@/lib/store/audit-describe";
import type { Project } from "@/types";

/** Comme `updateProject` du store : le détail est enregistré à chaque mise à jour. */
function update(project: Project, updater: (project: Project) => Project) {
  return recordAuditChanges(project, updater(project));
}

describe("journal d'audit : détail et annulation", () => {
  beforeEach(() => forgetRawSnapshots());

  it("enregistre ce qu'une entrée a changé, et seulement cela", () => {
    const project = createSampleProject();
    const rule = project.rules[0];
    const next = update(project, (p) =>
      patchRules(p, p.rules.map((item) => (item.id === rule.id ? { ...item, active: !item.active } : item))),
    );
    const changeSet = changeSetFor(next, next.auditLog[0].id)!;
    assert.deepEqual(Object.keys(changeSet.lists), ["rules"]);
    assert.equal(changeSet.lists.rules.modified.length, 1);
    const lines = describeChangeSet(changeSet);
    assert.equal(lines[0].label, rule.name);
    assert.match(lines[0].details!.join(" "), /active : (oui|non) → (oui|non)/);
  });

  it("annule une ancienne entrée en gardant les modifications plus récentes", () => {
    let project = createSampleProject();
    const [first, second] = project.rules;
    project = update(project, (p) => patchRules(p, p.rules.filter((item) => item.id !== first.id)));
    const removalId = project.auditLog[0].id;
    project = update(project, (p) => editProjectDetails(p, { name: "Nouveau nom", researchType: "nutrition", discipline: p.discipline, description: p.description }));
    project = update(project, (p) => patchRules(p, p.rules.map((item) => (item.id === second.id ? { ...item, active: !item.active } : item))));

    const undone = update(project, (p) => undoAuditEntry(p, removalId)!);
    // La règle retirée revient à sa place, le renommage et l'autre changement restent.
    assert.equal(undone.rules[0].id, first.id);
    assert.equal(undone.rules.find((item) => item.id === second.id)!.active, !second.active);
    assert.equal(undone.name, "Nouveau nom");
    assert.equal(undone.auditLog[0].action, "Modification annulée");
    assert.equal(changeSetFor(undone, removalId)!.undoneBy, undone.auditLog[0].id);
    assert.deepEqual(checkUndo(undone, changeSetFor(undone, removalId)), { ok: false, reason: "undone" });

    // L'annulation s'annule à son tour.
    const redone = update(undone, (p) => undoAuditEntry(p, p.auditLog[0].id)!);
    assert.equal(redone.rules.some((item) => item.id === first.id), false);
  });

  it("renommage + type dans la même action : une seule annulation pour les deux", () => {
    let project = createSampleProject();
    const before = { name: project.name, type: project.researchType };
    project = update(project, (p) => editProjectDetails(p, { name: "X", researchType: "enquete", discipline: p.discipline, description: p.description }));
    assert.equal(changeSetFor(project, project.auditLog[0].id), changeSetFor(project, project.auditLog[1].id));
    const undone = update(project, (p) => undoAuditEntry(p, p.auditLog[1].id)!);
    assert.equal(undone.name, before.name);
    assert.equal(undone.researchType, before.type);
  });

  it("suppression d'une variable : colonnes rétablies, tant que les données n'ont pas changé depuis", () => {
    let project = createSampleProject();
    const dropped = "village";
    project = update(project, (p) => patchCodebook(p, p.codebook.filter((variable) => variable.name !== dropped)));
    const dropId = project.auditLog[0].id;
    assert.equal(project.raw.names.includes(dropped), false);
    assert.ok(changeSetFor(project, dropId)!.raw);

    const undone = update(project, (p) => undoAuditEntry(p, dropId)!);
    assert.equal(undone.raw.names.includes(dropped), true);
    assert.equal(undone.codebook.some((variable) => variable.name === dropped), true);

    // Après rechargement (versions des données oubliées) : annulation refusée, expliquée.
    forgetRawSnapshots();
    assert.deepEqual(checkUndo(project, changeSetFor(project, dropId)), { ok: false, reason: "raw_lost" });
  });

  it("une entrée sans effet sur le projet (export) n'a rien à annuler", () => {
    const project = createSampleProject();
    const next = update(project, (p) => ({
      ...p,
      exportHistory: [{ id: "e", format: "csv", filename: "x.csv", rows: 1, createdAt: "" }],
      auditLog: [{ id: "log-export", timestamp: "", user: "u", action: "Export", details: "" }, ...p.auditLog],
    }));
    assert.equal(changeSetFor(next, "log-export"), undefined);
    assert.deepEqual(checkUndo(next, undefined), { ok: false, reason: "nothing" });
  });
});
