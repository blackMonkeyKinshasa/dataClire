import { test } from "node:test";
import assert from "node:assert/strict";
import { canChangeRoleOf, privileges, privilegesOf } from "./roles";

test("droits : chaque rôle a ceux des rôles en dessous", () => {
  const count = (role: Parameters<typeof privilegesOf>[0]) => privilegesOf(role).length;
  assert.ok(count("viewer") < count("analyst"));
  assert.ok(count("analyst") < count("researcher"));
  assert.ok(count("researcher") < count("admin"));
  assert.ok(count("admin") < count("owner"));
  assert.equal(count("owner"), privileges().length);
});

test("droits : budget et noms des enquêteurs à partir de chercheur, pseudonymes dès analyste", () => {
  const keys = (role: Parameters<typeof privilegesOf>[0]) => privilegesOf(role).map((item) => item.key);
  assert.ok(keys("analyst").includes("pseudonyms"));
  assert.ok(!keys("analyst").includes("budget"));
  assert.ok(!keys("analyst").includes("field"));
  assert.ok(keys("researcher").includes("budget"));
  assert.ok(!keys("viewer").includes("data"));
});

test("changer un rôle : propriétaire pour tous, administrateur pour les non-administrateurs, jamais soi-même", () => {
  assert.equal(canChangeRoleOf("owner", "admin", false), true);
  assert.equal(canChangeRoleOf("owner", "owner", false), true);
  assert.equal(canChangeRoleOf("admin", "researcher", false), true);
  assert.equal(canChangeRoleOf("admin", "admin", false), false);
  assert.equal(canChangeRoleOf("admin", "owner", false), false);
  assert.equal(canChangeRoleOf("researcher", "viewer", false), false);
  assert.equal(canChangeRoleOf("owner", "viewer", true), false);
});
