import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { flushReports, pendingReports, queueReport, reportKindLabel, reportStatusTone, type PendingReport } from "@/lib/collect/field-reports";

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const report = (id: string): PendingReport => ({
  clientId: id,
  surveyId: "s",
  surveyTitle: "Ménages",
  kind: "refusal",
  message: `msg ${id}`,
  createdAt: "2026-12-20T10:00:00Z",
});

describe("signalements de terrain", () => {
  it("libellés et tons d'état", () => {
    assert.equal(reportKindLabel("refusal"), "Refus de participer");
    assert.equal(reportKindLabel("inconnu"), "Autre remarque");
    assert.equal(reportStatusTone("open"), "amber");
    assert.equal(reportStatusTone("resolved"), "emerald");
  });

  it("file par personne, sans doublon", () => {
    const store = memory();
    queueReport("a", report("1"), store);
    queueReport("a", report("1"), store);
    queueReport("b", report("2"), store);
    assert.equal(pendingReports("a", store).length, 1);
    assert.equal(pendingReports("b", store).length, 1);
  });

  it("hors réseau : tout reste, dans l'ordre", async () => {
    const store = memory();
    queueReport("a", report("1"), store);
    queueReport("a", report("2"), store);
    const result = await flushReports(
      "a",
      async () => {
        throw new Error("network");
      },
      store,
    );
    assert.deepEqual(result, { sent: 0, rejected: [], offline: true });
    assert.deepEqual(
      pendingReports("a", store).map((item) => item.clientId),
      ["1", "2"],
    );
  });

  it("envoyés retirés, refusés rapportés, coupure au milieu gardée", async () => {
    const store = memory();
    for (const id of ["1", "2", "3", "4"]) queueReport("a", report(id), store);
    const result = await flushReports(
      "a",
      async (item) => {
        if (item.clientId === "2") throw new Error("P0002");
        if (item.clientId === "3") throw new Error("network");
      },
      store,
    );
    assert.equal(result.sent, 1);
    assert.deepEqual(
      result.rejected.map((item) => item.clientId),
      ["2"],
    );
    assert.deepEqual(
      pendingReports("a", store).map((item) => item.clientId),
      ["3", "4"],
    );
    await flushReports("a", async () => undefined, store);
    assert.equal(store.data.size, 0, "file vide : clé supprimée");
  });
});
