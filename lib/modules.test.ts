import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_PROJECT_ID } from "@/lib/auth/account";
import { safeNext } from "@/lib/auth/onboarding";
import { currentProject, moduleHref, moduleTab } from "@/lib/modules";

test("module : connexion d'abord, puis retour au module", () => {
  assert.equal(moduleHref("rapports", false), "/app/module?m=rapports");
  const next = new URL(moduleHref("rapports", true), "https://x.example").searchParams.get("next");
  assert.equal(safeNext(next), "/app/module?m=rapports");
});

test("module : étape du projet, exploration par défaut", () => {
  assert.equal(moduleTab("scripts"), "script");
  assert.equal(moduleTab("toString"), "eda");
  assert.equal(moduleTab(null), "eda");
});

test("projet courant : dernier ouvert, sinon dernier modifié, jamais la démo", () => {
  const demo = { id: DEMO_PROJECT_ID, updatedAt: "2026-12-28" };
  const a = { id: "a", updatedAt: "2026-12-01" };
  const b = { id: "b", updatedAt: "2026-12-20" };
  assert.equal(currentProject([demo], DEMO_PROJECT_ID), null);
  assert.equal(currentProject([demo, a, b], "a"), a);
  assert.equal(currentProject([demo, a, b], DEMO_PROJECT_ID), b);
});
