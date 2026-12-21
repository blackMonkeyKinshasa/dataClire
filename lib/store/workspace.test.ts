import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APP_PERSIST_KEY } from "@/lib/brand";
import { LEGACY_WORKSPACE, ownsLegacyWorkspace, workspaceName } from "@/lib/store/workspace";

describe("espaces locaux par compte", () => {
  it("mode local : une seule clé, la clé historique", () => {
    assert.equal(workspaceName(null, false), APP_PERSIST_KEY);
    assert.equal(workspaceName("u1", false), APP_PERSIST_KEY);
  });

  it("comptes cloud : une clé par compte, un espace invité séparé", () => {
    assert.equal(workspaceName("u1", true), `${APP_PERSIST_KEY}:u:u1`);
    assert.notEqual(workspaceName("u1", true), workspaceName("u2", true));
    assert.equal(workspaceName(null, true), `${APP_PERSIST_KEY}:guest`);
    assert.notEqual(workspaceName(null, true), LEGACY_WORKSPACE);
  });

  it("l'ancien espace revient à son propriétaire, pas à un autre compte", () => {
    const legacy = { user: { id: "u1", email: "a@example.org" }, projects: [] };
    assert.equal(ownsLegacyWorkspace(legacy, "u1"), true);
    assert.equal(ownsLegacyWorkspace(legacy, "u2"), false);
  });

  it("ancien espace sans propriétaire cloud : repris par le premier compte", () => {
    assert.equal(ownsLegacyWorkspace({ user: null, projects: [] }, "u2"), true);
    assert.equal(ownsLegacyWorkspace({ user: { id: "usr_x", email: "local@dataclira.demo" } }, "u2"), true);
    assert.equal(ownsLegacyWorkspace(null, "u2"), false);
  });
});
