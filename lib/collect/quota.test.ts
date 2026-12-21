import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseQuota, quotaLeft, quotaState, teamQuotaRoom } from "@/lib/collect/quota";

describe("quotas de fiches", () => {
  it("état face au quota", () => {
    assert.equal(quotaState(3, null), "none");
    assert.equal(quotaState(3, 5), "progress");
    assert.equal(quotaState(5, 5), "reached");
    assert.equal(quotaState(6, 5), "over");
  });

  it("fiches restantes", () => {
    assert.equal(quotaLeft(3, undefined), null);
    assert.equal(quotaLeft(3, 5), 2);
    assert.equal(quotaLeft(8, 5), 0);
  });

  it("reste à répartir dans l'équipe", () => {
    const members = [
      { id: "ali", quota: 3 },
      { id: "ben", quota: null },
      { id: "cleo", quota: 1 },
    ];
    assert.equal(teamQuotaRoom(null, members), null);
    assert.equal(teamQuotaRoom(5, members), 1);
    assert.equal(teamQuotaRoom(5, members, "ali"), 4, "le quota en cours de modification ne compte pas");
    assert.equal(teamQuotaRoom(2, members), 0, "jamais négatif");
  });

  it("saisie d'un quota", () => {
    assert.deepEqual(parseQuota(""), { ok: true, quota: null });
    assert.deepEqual(parseQuota(" 1 200 "), { ok: true, quota: 1200 });
    assert.deepEqual(parseQuota("0"), { ok: false });
    assert.deepEqual(parseQuota("2,5"), { ok: false });
    assert.deepEqual(parseQuota("10000001"), { ok: false });
  });
});
