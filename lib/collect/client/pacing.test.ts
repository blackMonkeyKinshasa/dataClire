import assert from "node:assert/strict";
import { test } from "node:test";
import { autoSyncDelay, isBusy, onlineDelay, retryDelay } from "./pacing";

test("délais tirés au hasard, bornés", () => {
  assert.equal(
    autoSyncDelay(() => 0),
    60_000,
  );
  assert.equal(
    autoSyncDelay(() => 1),
    180_000,
  );
  assert.equal(
    onlineDelay(() => 0),
    2_000,
  );
  assert.equal(
    onlineDelay(() => 1),
    30_000,
  );
});

test("nouvel essai : doublé à chaque fois, plafonné à 15 min, avec gigue", () => {
  assert.equal(
    retryDelay(0, () => 0.5),
    30_000,
  );
  assert.equal(
    retryDelay(1, () => 0.5),
    60_000,
  );
  assert.equal(
    retryDelay(3, () => 0.5),
    240_000,
  );
  assert.equal(
    retryDelay(20, () => 0.5),
    900_000,
  );
  assert.equal(
    retryDelay(0, () => 0),
    15_000,
  );
  assert.equal(
    retryDelay(20, () => 1),
    1_350_000,
  );
  assert.ok(isBusy("busy") && !isBusy("network"));
});
