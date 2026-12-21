import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyWorkspaceState, linkAfterSave, restingState, workspaceState } from "@/lib/cloud/workspace-state";
import { createSampleProject } from "@/lib/sample-data";
import type { CloudLink, Project } from "@/types";

const link: CloudLink = { orgId: "o", orgName: "Labo", projectId: "p", datasetId: "d", versionId: "v", syncedAt: "2026-12-01T10:00:00Z" };

describe("état de travail d'un projet cloud", () => {
  it("sans données ni état propre à l'appareil", () => {
    const project = { ...createSampleProject(), storage: "cloud", cloud: link, auditChanges: [] } as Project;
    const state = workspaceState(project) as Record<string, unknown>;
    for (const key of ["id", "raw", "clean", "storage", "cloud", "auditChanges"]) assert.equal(key in state, false, key);
    assert.deepEqual(state.codebook, project.codebook);
    assert.deepEqual(state.rules, project.rules);
  });

  it("même projet, même texte (empreinte stable)", () => {
    const project = createSampleProject();
    const restored = applyWorkspaceState(project, JSON.parse(JSON.stringify(workspaceState(project))));
    assert.equal(JSON.stringify(workspaceState(restored)), JSON.stringify(workspaceState(project)));
  });

  it("aller-retour : le travail revient sur un autre appareil, l'identifiant local reste", () => {
    const source = createSampleProject();
    const edited = { ...source, rules: source.rules.slice(0, 1), patches: [{ id: "x" }] } as unknown as Project;
    const other = { ...createSampleProject(), id: "local_2" };
    const restored = applyWorkspaceState(other, JSON.parse(JSON.stringify(workspaceState(edited))));
    assert.equal(restored.id, "local_2");
    assert.equal(restored.raw, other.raw);
    assert.equal(restored.rules.length, 1);
    assert.deepEqual(restored.patches, [{ id: "x" }]);
  });

  it("état illisible ou clés inconnues : ignorés", () => {
    const project = createSampleProject();
    assert.equal(applyWorkspaceState(project, null), project);
    assert.equal(applyWorkspaceState(project, [1, 2]), project);
    const restored = applyWorkspaceState(project, { id: "pirate", raw: null, rules: "x" }) as Project & { id: string };
    assert.equal(restored.id, project.id);
    assert.equal(restored.raw, project.raw);
    assert.equal(restored.rules, project.rules);
  });

  it("état affiché au repos", () => {
    assert.equal(restingState({ storage: "local" }, "h"), "local");
    assert.equal(restingState({ storage: "cloud", cloud: link }, "h"), "pending");
    assert.equal(restingState({ storage: "cloud", cloud: { ...link, contentHash: "h" } }, "h"), "saved");
    assert.equal(restingState({ storage: "cloud", cloud: { ...link, contentHash: "h" } }, "g"), "pending");
  });

  it("lien après enregistrement", () => {
    const next = linkAfterSave(link, { revision: 3, savedAt: "2026-12-02T08:00:00Z", contentHash: "h", rawSha: "s", rawPath: "org/o/x.csv" });
    assert.equal(next.revision, 3);
    assert.equal(next.syncedAt, "2026-12-02T08:00:00Z");
    assert.equal(next.orgName, "Labo");
  });
});
