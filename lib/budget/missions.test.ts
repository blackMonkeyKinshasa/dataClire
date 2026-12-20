import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { missionOutbox, missionOverdue, missionsSummary, missionTotals, type PortfolioMission } from "@/lib/budget/missions";

const mission = (partial: Partial<PortfolioMission> = {}): PortfolioMission => ({
  budget: 1500000,
  status: "open",
  returned: 0,
  startsOn: "2026-12-01",
  endsOn: "2026-12-31",
  advances: [],
  expenses: [],
  ...partial,
});

describe("missions de terrain", () => {
  it("totaux : en main, solde, reste de l'enveloppe", () => {
    const totals = missionTotals(
      mission({ returned: 0 }),
      [{ amount: 600000 }, { amount: 0.1 }, { amount: 0.2 }],
      [
        { amount: 45000, status: "accepted" },
        { amount: 80000, status: "rejected" },
        { amount: 20000.15, status: "submitted" },
      ],
    );
    assert.equal(totals.advanced, 600000.3, "somme en centimes, sans erreur d'arrondi");
    assert.equal(totals.accepted, 45000);
    assert.equal(totals.pending, 20000.15);
    assert.equal(totals.rejected, 80000);
    assert.equal(totals.inHand, 535000.15);
    assert.equal(totals.balance, 555000.3);
    assert.equal(totals.remaining, 1434999.85);
    assert.equal(totals.overBudget, false);
  });

  it("mission soldée : solde nul une fois le reliquat rendu", () => {
    const totals = missionTotals(mission({ status: "closed", returned: 555000 }), [{ amount: 600000 }], [{ amount: 45000, status: "accepted" }]);
    assert.equal(totals.balance, 0);
  });

  it("dépassements : enveloppe et avances", () => {
    const totals = missionTotals(
      mission({ budget: 100 }),
      [{ amount: 150 }],
      [
        { amount: 80, status: "accepted" },
        { amount: 30, status: "submitted" },
      ],
    );
    assert.equal(totals.overBudget, true);
    assert.equal(totals.overAdvanced, true);
    assert.equal(totals.balance, 70);
    const owed = missionTotals(mission({ budget: 100 }), [{ amount: 50 }], [{ amount: 80, status: "accepted" }]);
    assert.equal(owed.balance, -30, "négatif : l'organisation rembourse");
  });

  it("retard et portefeuille", () => {
    assert.equal(missionOverdue(mission({ endsOn: "2026-12-10" }), "2026-12-20"), true);
    assert.equal(missionOverdue(mission({ endsOn: "2026-12-10", status: "closed" }), "2026-12-20"), false);
    const summary = missionsSummary(
      [
        mission({
          endsOn: "2026-12-10",
          advances: [{ amount: 1000 }],
          expenses: [
            { amount: 400, status: "accepted" },
            { amount: 100, status: "submitted" },
          ],
        }),
        mission({ status: "closed", returned: 0, advances: [{ amount: 500 }], expenses: [{ amount: 500, status: "accepted" }] }),
      ],
      "2026-12-20",
    );
    assert.equal(summary.count, 2);
    assert.equal(summary.open, 1);
    assert.equal(summary.outstanding, 600);
    assert.equal(summary.pendingCount, 1);
    assert.equal(summary.overdue, 1);
    assert.equal(summary.accepted, 900);
  });

  it("file d'attente du téléphone", async () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    missionOutbox.add("sam", { clientId: "1", missionId: "m", spentOn: "2026-12-20", category: "transport", label: "Moto", amount: 45000, payee: "" }, store);
    const result = await missionOutbox.flush("sam", async () => undefined, store);
    assert.equal(result.sent, 1);
    assert.equal(missionOutbox.list("sam", store).length, 0);
  });
});
