import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  canonicalJson,
  checkAnswer,
  checkForm,
  checkSubmission,
  cleanAnswers,
  isRelevant,
  newSubmissionId,
  submissionChecksum,
  suggestName,
  UUID_RE,
  visibleQuestions,
  type SurveyForm,
} from "@/lib/collect/form";
import { sha256Hex } from "@/lib/collect/sha256";
import { formCodebook, mergedQuestions, submissionsTable } from "@/lib/collect/to-project";
import type { Submission } from "@/lib/collect/types";

const form: SurveyForm = {
  questions: [
    { id: "1", name: "child_id", label: "Identifiant", type: "text", required: true, role: "ID" },
    { id: "2", name: "sexe", label: "Sexe", type: "select_one", required: true, choices: [{ value: "1", label: "Garçon" }, { value: "2", label: "Fille" }] },
    { id: "3", name: "age_mois", label: "Âge", type: "integer", required: true, min: 6, max: 59, unit: "mois" },
    { id: "4", name: "pb_mm", label: "PB", type: "decimal", required: false, min: 70, max: 250, unit: "mm" },
    { id: "5", name: "malade", label: "Malade ?", type: "select_one", required: true, choices: [{ value: "oui", label: "Oui" }, { value: "non", label: "Non" }] },
    { id: "6", name: "symptomes", label: "Symptômes", type: "select_multiple", required: true, choices: [{ value: "fievre", label: "Fièvre" }, { value: "toux", label: "Toux" }], relevant: [{ question: "malade", op: "eq", value: "oui" }] },
    { id: "7", name: "fievre_jours", label: "Jours de fièvre", type: "integer", required: true, min: 0, max: 30, relevant: [{ question: "symptomes", op: "selected", value: "fievre" }] },
  ],
};

describe("collecte : questionnaire", () => {
  it("SHA-256 identique à celui de Node (accents compris)", () => {
    for (const text of ["", "abc", "Dépistage nutritionnel — œdèmes 6–59 mois", "x".repeat(1000)]) {
      assert.equal(sha256Hex(text), createHash("sha256").update(text, "utf8").digest("hex"));
    }
  });

  it("contrôle les réponses : obligatoire, entier, bornes, modalités, date", () => {
    const [, sexe, age, pb] = form.questions;
    assert.equal(checkAnswer(age, null), "required");
    assert.equal(checkAnswer(age, "12,5"), "not_integer");
    assert.equal(checkAnswer(age, 4), "below_min");
    assert.equal(checkAnswer(age, 60), "above_max");
    assert.equal(checkAnswer(age, "24"), null);
    assert.equal(checkAnswer(pb, null), null);
    assert.equal(checkAnswer(pb, "123,5"), null);
    assert.equal(checkAnswer(sexe, "3"), "bad_choice");
    assert.equal(checkAnswer({ id: "d", name: "d", label: "d", type: "date", required: false, min: "2026-01-01" }, "2025-12-31"), "below_min");
    assert.equal(checkAnswer({ id: "d", name: "d", label: "d", type: "date", required: false }, "2026-02-30"), "bad_date");
    assert.equal(checkAnswer({ id: "d", name: "d", label: "d", type: "date", required: false }, "2028-02-29"), null);
  });

  it("conditions d'affichage en cascade et nettoyage des réponses cachées", () => {
    const answers = { malade: "oui", symptomes: ["fievre"], fievre_jours: 3 };
    assert.equal(isRelevant(form, form.questions[6], answers), true);
    const healthy = { ...answers, malade: "non" };
    // « malade = non » cache les symptômes, donc aussi les jours de fièvre.
    assert.deepEqual(visibleQuestions(form, healthy).map((question) => question.name), ["child_id", "sexe", "age_mois", "pb_mm", "malade"]);
    assert.deepEqual(cleanAnswers(form, { child_id: "A1", ...healthy }), { child_id: "A1", malade: "non" });
  });

  it("contrôle une fiche entière (questions cachées ignorées, questions inconnues signalées)", () => {
    const ok = { child_id: "A1", sexe: "2", age_mois: 30, malade: "non", fievre_jours: 99 };
    assert.deepEqual(checkSubmission(form, ok), []);
    const bad = { child_id: "A1", sexe: "2", age_mois: 70, malade: "oui", pirate: "x" };
    assert.deepEqual(
      checkSubmission(form, bad).map((item) => `${item.question}:${item.issue}`),
      ["pirate:unknown_question", "age_mois:above_max", "symptomes:required"],
    );
  });

  it("contrôle le questionnaire avant publication", () => {
    assert.deepEqual(checkForm(form), []);
    const broken: SurveyForm = {
      questions: [
        { id: "a", name: "1abc", label: "", type: "select_one", required: false, choices: [] },
        { id: "b", name: "x", label: "X", type: "integer", required: false, min: 10, max: 1, relevant: [{ question: "y", op: "answered" }] },
        { id: "c", name: "X", label: "Y", type: "text", required: false },
        { id: "d", name: "_enumerator", label: "Z", type: "text", required: false },
      ],
    };
    assert.deepEqual(
      checkForm(broken).map((problem) => problem.code),
      ["bad_name", "no_label", "no_choices", "bad_bounds", "bad_condition", "duplicate_name", "bad_name"],
    );
    assert.deepEqual(checkForm({ questions: [] }).map((problem) => problem.code), ["empty"]);
  });

  it("nom de variable proposé depuis le libellé", () => {
    assert.equal(suggestName("Poids de l'enfant (kg)"), "poids_de_l_enfant_kg");
    assert.equal(suggestName("Âge", ["age"]), "age_2");
    assert.equal(suggestName("123"), "q_123");
  });

  it("empreinte stable quel que soit l'ordre des clés, et sensible au contenu", () => {
    const payload = { id: newSubmissionId(), surveyId: "s", version: 2, answers: { b: 1, a: ["x"] }, startedAt: "t0", completedAt: "t1" };
    assert.match(payload.id, UUID_RE);
    assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
    const same = submissionChecksum({ ...payload, answers: { a: ["x"], b: 1 } });
    assert.equal(submissionChecksum(payload), same);
    assert.notEqual(submissionChecksum({ ...payload, answers: { a: ["x"], b: 2 } }), same);
  });

  it("fiches → tableau et dictionnaire DataClira (toutes versions)", () => {
    const v1 = { version: 1, publishedAt: "", form: { questions: form.questions.slice(0, 3) } };
    const v2 = { version: 2, publishedAt: "", form: { questions: [form.questions[0], form.questions[2], form.questions[3]] } };
    const questions = mergedQuestions([v1, v2]);
    assert.deepEqual(questions.map((question) => question.name), ["child_id", "age_mois", "pb_mm", "sexe"]);
    const codebook = formCodebook(questions);
    const age = codebook.find((variable) => variable.name === "age_mois")!;
    assert.deepEqual([age.type, age.min, age.max, age.label], ["numeric", 6, 59, "Âge (mois)"]);
    assert.equal(codebook.find((variable) => variable.name === "sexe")!.type, "binary");
    const submissions: Submission[] = [
      { id: "s1", surveyId: "x", version: 1, enumeratorId: "e1", answers: { child_id: "A", sexe: "1", age_mois: 12 }, startedAt: "", completedAt: "2026-03-01T10:00:00Z", receivedAt: "", checksum: "", status: "ok" },
      { id: "s2", surveyId: "x", version: 2, enumeratorId: "e2", answers: { child_id: "B", age_mois: "30", pb_mm: "121,5" }, startedAt: "", completedAt: "2026-03-02T10:00:00Z", receivedAt: "", checksum: "", status: "ok" },
    ];
    const table = submissionsTable(questions, submissions, { e1: "Awa" });
    assert.equal(table.rowCount, 2);
    assert.deepEqual(table.names, ["child_id", "age_mois", "pb_mm", "sexe", "_submission_id", "_enumerator", "_submitted_at", "_form_version"]);
  });
});

it("zone de la fiche (_zone) : gardée par cleanAnswers, jamais « question inconnue »", () => {
  const form = { questions: [{ id: "q1", name: "chef", type: "text" as const, label: "Chef", required: false }] };
  const answers = { chef: "Mbala", _zone: "zone-1", autre: "x" };
  assert.deepEqual(cleanAnswers(form, answers), { _zone: "zone-1", chef: "Mbala" });
  assert.deepEqual(checkSubmission(form, answers), [{ question: "autre", issue: "unknown_question" }]);
});

it("fichiers joints : nom « identifiant.extension » du bon format seulement", async () => {
  const { checkAnswer, mediaMime, mediaAnswers } = await import("@/lib/collect/form");
  const id = "0f8e3f5c-2b1a-4c3d-9e8f-123456789abc";
  const photo = { id: "q", name: "photo", label: "Photo", type: "photo" as const, required: true };
  assert.equal(checkAnswer(photo, `${id}.jpg`), null);
  assert.equal(checkAnswer(photo, `${id}.png`), "bad_media");
  assert.equal(checkAnswer(photo, "../../etc/passwd"), "bad_media");
  assert.equal(checkAnswer(photo, `${id}.jpg.html`), "bad_media");
  assert.equal(checkAnswer(photo, ""), "required");
  assert.equal(mediaMime("signature", `${id}.png`), "image/png");
  assert.equal(mediaMime("audio", `${id}.m4a`), "audio/mp4");
  assert.equal(mediaMime("file", `${id}.svg`), null);
  assert.equal(mediaMime("file", `${id}.html`), null);
  assert.deepEqual(
    mediaAnswers([photo, { id: "t", name: "nom", label: "Nom", type: "text", required: false }], { photo: `${id}.jpg`, nom: `${id}.jpg` }).map((m) => m.fileName),
    [`${id}.jpg`],
  );
});
