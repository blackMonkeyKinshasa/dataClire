import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadReportDraft, missionReportModel, missionReportOutbox, saveReportDraft, type MissionReport } from "@/lib/budget/mission-report";

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
};

const report: MissionReport = {
  id: "r1",
  kind: "interim",
  periodStart: "2026-12-01",
  periodEnd: "2026-12-10",
  activities: "Visite de Bikoro\n\nFormation de 4 enquêteurs",
  results: "",
  difficulties: "Pluie",
  recommendations: "Prévoir une pirogue",
  status: "approved",
  revision: 2,
  note: "Merci",
  submittedAt: "2026-12-10T12:00:00Z",
};

describe("rapports de mission", () => {
  it("modèle d'export : rubriques, situation financière, détail et visa", () => {
    const model = missionReportModel({
      orgName: "Labo",
      projectName: "Nutrition",
      currency: "USD",
      supervisor: "Sam",
      surveyTitle: null,
      mission: { title: "Mbandaka", place: "Mbandaka", budget: 500, status: "open", returned: 0, startsOn: "2026-12-01", endsOn: "2026-12-31" },
      advances: [{ amount: 300, givenOn: "2026-12-01", method: "mobile_money", reference: "MP-1" }],
      expenses: [
        { spentOn: "2026-12-02", category: "transport", label: "Moto", amount: 120, status: "accepted" },
        { spentOn: "2026-12-03", category: "per_diem", label: "Repas", amount: 45, status: "rejected" },
      ],
      report,
      reviewer: "Nadia",
    });
    assert.match(model.title, /Mbandaka/);
    assert.deepEqual(
      model.sections.map((section) => section.id),
      ["mission", "activities", "results", "difficulties", "recommendations", "finance", "expenses", "advances", "review"],
    );
    assert.deepEqual(model.sections[1].paragraphs, ["Visite de Bikoro", "Formation de 4 enquêteurs"], "un paragraphe par ligne");
    assert.equal(model.sections[2].paragraphs.length, 1, "rubrique vide : mention « rien à signaler »");
    const finance = model.sections.find((section) => section.id === "finance")!;
    const balance = finance.table!.rows.at(-1)!;
    assert.match(balance[1], /180/);
    assert.match(model.sections.at(-1)!.paragraphs[0], /Nadia/);
    assert.match(model.authors, /version 2/);
  });

  it("brouillon et file d'attente sur le téléphone", async () => {
    const storage = memory();
    assert.equal(loadReportDraft("a", "m", storage), null);
    const draft = { ...report, reportId: null };
    saveReportDraft("a", "m", draft, storage);
    assert.equal(loadReportDraft("a", "m", storage)?.activities, report.activities);
    saveReportDraft("a", "m", null, storage);
    assert.equal(loadReportDraft("a", "m", storage), null);

    missionReportOutbox.add("a", { ...draft, clientId: "c1", missionId: "m" }, storage);
    const result = await missionReportOutbox.flush("a", async () => "ok", storage);
    assert.equal(result.sent, 1);
    assert.equal(missionReportOutbox.list("a", storage).length, 0);
  });
});
