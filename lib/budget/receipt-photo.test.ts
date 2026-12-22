import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fitWithin, pickCompressed, receiptOutbox, receiptPath } from "@/lib/budget/receipt-photo";

describe("photo du reçu de mission", () => {
  it("réduit le plus grand côté à 1600 px sans jamais agrandir", () => {
    assert.deepEqual(fitWithin(4000, 3000), { width: 1600, height: 1200 });
    assert.deepEqual(fitWithin(3000, 4000), { width: 1200, height: 1600 });
    assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
    assert.deepEqual(fitWithin(0, 0), { width: 1, height: 1 });
  });

  it("un fichier par dépense, rangé sous le superviseur", () => {
    assert.equal(receiptPath("a1", "c2"), "a1/c2.jpg");
  });

  it("file d'envoi : une seule photo par dépense, gardée si le réseau manque", async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    receiptOutbox.add("agent", { clientId: "e1", missionId: "m" }, storage);
    receiptOutbox.add("agent", { clientId: "e1", missionId: "m" }, storage);
    assert.equal(receiptOutbox.list("agent", storage).length, 1);
    const offline = await receiptOutbox.flush("agent", async () => Promise.reject(new Error("network")), storage);
    assert.equal(offline.offline, true);
    assert.equal(receiptOutbox.list("agent", storage).length, 1);
    const sent = await receiptOutbox.flush("agent", async () => "attached", storage);
    assert.equal(sent.sent, 1);
    assert.equal(receiptOutbox.list("agent", storage).length, 0);
  });
});

describe("compression du reçu (ADR 0033)", () => {
  it("garde le premier essai sous 400 Ko, sinon le plus petit sous 5 Mo", () => {
    assert.equal(pickCompressed([900_000, 380_000, 200_000]), 1);
    assert.equal(pickCompressed([900_000, 700_000, 600_000]), 2);
    assert.equal(pickCompressed([9_000_000, 8_000_000]), -1);
    assert.equal(pickCompressed([]), -1);
  });
});
