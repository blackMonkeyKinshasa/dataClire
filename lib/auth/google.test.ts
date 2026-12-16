import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createNonce } from "@/lib/auth/google";

test("nonce : la version pour Google est le SHA-256 hexadécimal de la version brute", async () => {
  const first = await createNonce();
  const second = await createNonce();
  assert.notEqual(first.raw, second.raw);
  assert.match(first.hashed, /^[0-9a-f]{64}$/);
  assert.equal(first.hashed, createHash("sha256").update(first.raw).digest("hex"));
});
