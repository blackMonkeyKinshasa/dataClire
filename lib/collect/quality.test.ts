import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Question, SurveyForm } from "@/lib/collect/form";
import { issuesCsv, qualityReport } from "@/lib/collect/quality";
import type { Submission, SurveyVersion } from "@/lib/collect/types";

const questions: Question[] = [
  { id: "1", name: "age", label: "Âge (mois)", type: "integer", required: true, min: 6, max: 59 },
  { id: "2", name: "poids", label: "Poids (kg)", type: "decimal", required: false },
  { id: "3", name: "malade", label: "Malade ?", type: "select_one", required: false, choices: [{ value: "1", label: "Oui" }, { value: "0", label: "Non" }] },
  { id: "4", name: "symptome", label: "Symptôme", type: "text", required: false, relevant: [{ question: "malade", op: "eq", value: "1" }] },
];
const form: SurveyForm = { questions };
const versions: SurveyVersion[] = [{ version: 1, publishedAt: "2026-01-01T00:00:00Z", form }];

function submission(index: number, answers: Submission["answers"], minutes = 10, enumerator = "awa"): Submission {
  const start = Date.UTC(2026, 0, 2, 8, 0, 0) + index * 3_600_000;
  return {
    id: `s${index}`,
    surveyId: "svy",
    version: 1,
    enumeratorId: enumerator,
    answers,
    startedAt: new Date(start).toISOString(),
    completedAt: new Date(start + minutes * 60_000).toISOString(),
    receivedAt: new Date(start + minutes * 60_000).toISOString(),
    checksum: "x",
    status: "ok",
  };
}

describe("contrôle qualité de la collecte", () => {
  // 30 fiches normales (poids 10–12,9 kg), puis des cas à repérer.
  const normal = Array.from({ length: 30 }, (_, i) => submission(i, { age: 12 + i, poids: 10 + (i % 30) / 10, malade: "0", symptome: null }));
  const odd = [
    submission(100, { age: 70, poids: 11, malade: "0" }, 10, "bintou"), // hors bornes
    submission(101, { age: 24, poids: 95, malade: "0" }, 10, "bintou"), // aberrant (kg saisis en grammes ?)
    submission(102, { age: 30, poids: null, malade: "1", symptome: "" }, 2, "bintou"), // vides + trop rapide
  ];
  const report = qualityReport(versions, questions, [...normal, ...odd]);
  const byName = Object.fromEntries(report.questions.map((q) => [q.name, q]));

  it("cases vides : seulement là où la question était posée", () => {
    assert.equal(byName.poids.empty, 1);
    assert.equal(byName.poids.asked, 33);
    // Symptôme n'est posé qu'aux malades : 1 fois, vide.
    assert.equal(byName.symptome.asked, 1);
    assert.equal(byName.symptome.empty, 1);
    assert.equal(byName.symptome.emptyRate, 1);
    assert.equal(report.complete, 32);
  });

  it("hors bornes et valeurs aberrantes", () => {
    assert.equal(byName.age.outOfRange, 1);
    assert.equal(byName.poids.outliers, 1);
    assert.deepEqual(
      report.issues.map((issue) => [issue.submissionId, issue.question, issue.kind]),
      [
        ["s100", "age", "range"],
        ["s101", "poids", "outlier"],
      ],
    );
    assert.ok(byName.poids.fences && byName.poids.fences.high < 95);
  });

  it("fiches trop rapides et classement des enquêteurs", () => {
    assert.deepEqual(report.fastSubmissions, ["s102"]);
    assert.equal(report.medianSeconds, 600);
    assert.equal(report.enumerators[0].id, "bintou");
    assert.deepEqual([report.enumerators[0].issues, report.enumerators[0].fast], [2, 1]);
  });

  it("export CSV des anomalies", () => {
    const csv = issuesCsv(report, { bintou: "Bintou" });
    assert.match(csv, /^fiche,enqueteur,question,valeur,probleme,attendu\n/);
    assert.match(csv, /s101,Bintou,poids,95,valeur aberrante,/);
  });

  it("100 000 fiches en quelques secondes au plus", () => {
    const many = Array.from({ length: 100_000 }, (_, i) =>
      submission(i, { age: 6 + (i % 54), poids: 8 + (i % 70) / 10, malade: i % 7 === 0 ? "1" : "0", symptome: i % 7 === 0 ? "fièvre" : null }, 8 + (i % 5), `e${i % 40}`),
    );
    many[500].answers.poids = 400;
    const started = performance.now();
    const big = qualityReport(versions, questions, many);
    const elapsed = performance.now() - started;
    assert.equal(big.total, 100_000);
    assert.ok(big.issues.some((issue) => issue.submissionId === "s500" && issue.question === "poids"));
    assert.ok(elapsed < 5000, `trop lent : ${Math.round(elapsed)} ms`);
  });
});
