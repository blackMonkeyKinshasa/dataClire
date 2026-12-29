import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caseSeries, changeSummary, cohortEvolution, dueOf, newCaseCode, parseFollowUpRows, toIsoDate, toValue } from "./follow-up";

const agents = [{ id: "a1", name: "Marie Kabila" }];

describe("parseFollowUpRows", () => {
  it("une ligne par visite : patients regroupés, valeurs des questions, données de départ", () => {
    const parsed = parseFollowUpRows(
      [
        ["ID patient", "Nom", "Sexe", "Infirmière", "Date de visite", "Glycémie", "Poids", ""],
        ["P001", "Mbuyi", "F", "marie kabila", "01/06/2026", "2,1", 82, "x"],
        ["P001", "", "F", "", "2026-09-01", 1.6, "", ""],
        ["P002", "Kalala", "M", "Inconnue", "15/08/2026", "", "", ""],
        ["", "Sans code", "", "", "", "", "", ""],
      ],
      ["glycemie", "poids"],
      agents,
    );
    assert.deepEqual(
      parsed.columns.map((column) => column.role),
      ["code", "label", "attribute", "agent", "date", "question", "question", "ignored"],
    );
    assert.deepEqual(parsed.cases, [
      { code: "P001", label: "Mbuyi", agentId: "a1", attributes: { Sexe: "F" } },
      { code: "P002", label: "Kalala", attributes: { Sexe: "M" } },
    ]);
    assert.deepEqual(parsed.visits, [
      { code: "P001", date: "2026-06-01", values: { glycemie: 2.1, poids: 82 } },
      { code: "P001", date: "2026-09-01", values: { glycemie: 1.6 } },
    ]);
    assert.deepEqual(parsed.unknownAgents, ["Inconnue"]);
    assert.equal(parsed.errors.length, 1);
    assert.match(parsed.errors[0], /Ligne 5/);
  });

  it("sans colonne de date : la visite prend la date d'entrée, sinon elle est signalée", () => {
    const parsed = parseFollowUpRows(
      [
        ["code", "date_inclusion", "glycemie"],
        ["A", "2026-01-05", "1.8"],
        ["B", "", "1.2"],
      ],
      ["glycemie"],
      [],
    );
    assert.deepEqual(parsed.cases[0], { code: "A", enrolledOn: "2026-01-05" });
    assert.deepEqual(parsed.visits, [{ code: "A", date: "2026-01-05", values: { glycemie: 1.8 } }]);
    assert.match(parsed.errors[0], /Ligne 3.*sans date/);
  });

  it("sans colonne de code : erreur claire", () => {
    assert.match(
      parseFollowUpRows(
        [
          ["nom", "age"],
          ["x", "3"],
        ],
        [],
        [],
      ).errors[0],
      /code patient/,
    );
  });
});

describe("dates et valeurs", () => {
  it("formats de date courants, dates impossibles refusées", () => {
    assert.equal(toIsoDate("2026-6-1"), "2026-06-01");
    assert.equal(toIsoDate("01.06.2026"), "2026-06-01");
    assert.equal(toIsoDate("31/02/2026"), undefined);
    assert.equal(toIsoDate(46174), "2026-06-01");
    assert.equal(toIsoDate("demain"), undefined);
  });
  it("nombres avec virgule, texte gardé", () => {
    assert.equal(toValue("2,5"), 2.5);
    assert.equal(toValue(" Type 2 "), "Type 2");
    assert.equal(toValue(""), undefined);
  });
});

describe("dueOf", () => {
  const today = "2027-01-10";
  it("en retard, bientôt, à jour, sans rythme, clos", () => {
    assert.deepEqual(dueOf({ status: "active", lastVisit: "2026-12-01" }, 30, today), { tone: "late", due: "2026-12-31", days: 10 });
    assert.deepEqual(dueOf({ status: "active", lastVisit: "2026-12-15" }, 30, today), { tone: "soon", due: "2027-01-14", days: -4 });
    assert.equal(dueOf({ status: "active", enrolledOn: "2027-01-05" }, 30, today).tone, "ok");
    assert.equal(dueOf({ status: "active", lastVisit: "2026-01-01" }, null, today).tone, "none");
    assert.equal(dueOf({ status: "closed", lastVisit: "2026-01-01" }, 30, today).tone, "closed");
  });
  it("sans visite ni date d'entrée : création du dossier", () => {
    assert.equal(dueOf({ status: "active", createdAt: "2026-11-01T08:00:00Z" }, 30, today).tone, "late");
  });
});

describe("évolution de la cohorte", () => {
  const points = [
    { caseId: "a", date: "2026-01-01", values: { g: 2 } },
    { caseId: "a", date: "2026-01-20", values: { g: 1.8 } },
    { caseId: "a", date: "2026-02-05", values: { g: 1.5 } },
    { caseId: "b", date: "2026-03-01", values: { g: "1,8" } },
    { caseId: "b", date: "2026-04-02", values: { g: 1.4 } },
    { caseId: "c", date: "2026-05-01", values: { g: 1.6, autre: "x" } },
    { caseId: "c", date: "2026-06-01", values: { g: null } },
  ];
  it("mois de suivi depuis la première visite, une valeur par patient et par mois", () => {
    assert.deepEqual(cohortEvolution(points, "g", 1), [
      { month: 0, patients: 3, mean: (1.8 + 1.8 + 1.6) / 3, median: 1.8 },
      { month: 1, patients: 2, mean: (1.5 + 1.4) / 2, median: 1.45 },
    ]);
    assert.deepEqual(
      cohortEvolution(points, "g", 3).map((bucket) => bucket.month),
      [0],
    );
  });
  it("baisse, stable, hausse entre première et dernière valeur", () => {
    const summary = changeSummary(
      [
        { visits: 3, firstValues: { g: 2 }, lastValues: { g: 1.5 } },
        { visits: 2, firstValues: { g: 1 }, lastValues: { g: 1.02 } },
        { visits: 2, firstValues: { g: 1 }, lastValues: { g: 1.5 } },
        { visits: 1, firstValues: { g: 1 }, lastValues: { g: 1 } },
      ],
      "g",
    );
    assert.deepEqual(summary && { ...summary, meanChange: Math.round(summary.meanChange * 1000) / 1000 }, {
      patients: 3,
      down: 1,
      stable: 1,
      up: 1,
      meanChange: 0.007,
      firstMean: 4 / 3,
      lastMean: 4.02 / 3,
    });
    assert.equal(changeSummary([], "g"), null);
  });
  it("courbe d'un patient : valeurs numériques seulement", () => {
    assert.deepEqual(
      caseSeries(
        [
          { date: "2026-01-01", values: { g: 2 } },
          { date: "2026-02-01", values: { g: "n/a" } },
        ],
        "g",
      ),
      [{ date: "2026-01-01", value: 2 }],
    );
  });
});

it("nouveau code patient : préfixe, date, suffixe", () => {
  assert.equal(
    newCaseCode("Hôpital", new Date("2027-01-10T09:00:00Z"), () => 0.5),
    "HOP-270110-I00",
  );
});
