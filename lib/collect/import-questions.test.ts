import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Papa from "papaparse";
import { checkForm, type SurveyForm } from "@/lib/collect/form";
import {
  boundsFromConstraint,
  conditionsFromRelevant,
  mergeImported,
  questionTemplateCsv,
  questionsFromCodebook,
  questionsFromSheets,
  questionsFromSurvey,
} from "@/lib/collect/import-questions";

describe("import de questions : XLSForm", () => {
  const survey = [
    ["type", "name", "label::Français (fr)", "label::English (en)", "hint", "required", "constraint", "relevant"],
    ["start", "start", "", "", "", "", "", ""],
    ["begin group", "menage", "Ménage", "Household", "", "", "", ""],
    ["text", "chef", "Nom du chef", "Head name", "", "yes", "", ""],
    ["integer", "age_mois", "Âge (mois)", "Age (months)", "", "true()", ". >= 6 and . <= 59", ""],
    ["select_one sexe", "sexe", "Sexe", "Sex", "", "yes", "", ""],
    ["select_multiple vacc", "vaccins", "Vaccins", "Vaccines", "", "", "", "${age_mois} > 12"],
    ["decimal", "poids", "Poids", "Weight", "en kg", "", ". > 0 and . < 40", "selected(${vaccins}, 'bcg') and ${sexe} = '1'"],
    ["calculate", "imc", "", "", "", "", "", ""],
    ["note", "fin", "Merci", "Thanks", "", "", "", "${age_mois} > 6 or ${sexe} = '2'"],
    ["end group", "", "", "", "", "", "", ""],
    ["text", "chef-bis", "Autre nom", "Other", "", "", "", ""],
  ];
  const choices = [
    ["list_name", "name", "label::Français (fr)"],
    ["sexe", "1", "Garçon"],
    ["sexe", "2", "Fille"],
    ["vacc", "bcg", "BCG"],
    ["vacc", "polio", "Polio"],
  ];
  const result = questionsFromSheets([
    { name: "survey", rows: survey },
    { name: "choices", rows: choices },
  ]);

  it("garde les questions, libellés français, choix et bornes", () => {
    assert.equal(result.source, "xlsform");
    assert.deepEqual(
      result.questions.map((q) => [q.name, q.type]),
      [
        ["chef", "text"],
        ["age_mois", "integer"],
        ["sexe", "select_one"],
        ["vaccins", "select_multiple"],
        ["poids", "decimal"],
        ["fin", "note"],
        ["chef_bis", "text"],
      ],
    );
    const [chef, age, sexe, vaccins, poids] = result.questions;
    assert.equal(chef.label, "Nom du chef");
    assert.equal(chef.required, true);
    assert.equal(vaccins.required, false);
    assert.deepEqual([age.min, age.max], [6, 59]);
    assert.deepEqual(sexe.choices, [
      { value: "1", label: "Garçon" },
      { value: "2", label: "Fille" },
    ]);
    assert.equal(poids.hint, "en kg");
    assert.deepEqual([poids.min, poids.max], [0, 40]);
  });

  it("reprend les conditions simples, signale les autres", () => {
    const [, , , vaccins, poids, fin] = result.questions;
    assert.deepEqual(vaccins.relevant, [{ question: "age_mois", op: "gt", value: "12" }]);
    assert.deepEqual(poids.relevant, [
      { question: "vaccins", op: "selected", value: "bcg" },
      { question: "sexe", op: "eq", value: "1" },
    ]);
    assert.equal(fin.relevant, undefined);
    assert.ok(result.warnings.some((w) => w.includes("condition d'affichage")));
    assert.ok(result.warnings.some((w) => w.includes("calcul « imc »")));
    assert.ok(result.warnings.some((w) => w.includes("chef-bis → chef_bis")));
    assert.ok(result.warnings.some((w) => w.includes("groupes")));
  });

  it("produit un questionnaire publiable", () => {
    assert.deepEqual(checkForm({ questions: result.questions }), []);
  });
});

describe("import de questions : liste simple", () => {
  it("lit le modèle CSV fourni", () => {
    const rows = Papa.parse<string[]>(questionTemplateCsv(), {
      skipEmptyLines: "greedy",
    }).data;
    const result = questionsFromSheets([{ name: "modele", rows }]);
    assert.equal(result.source, "list");
    assert.equal(result.questions.length, 8);
    const byName = Object.fromEntries(result.questions.map((q) => [q.name, q]));
    assert.equal(byName.age_mois.type, "integer");
    assert.equal(byName.age_mois.unit, "mois");
    assert.equal(byName.sexe.type, "select_one");
    assert.deepEqual(byName.sexe.choices?.[1], { value: "2", label: "Fille" });
    assert.equal(byName.vaccins.type, "select_multiple");
    assert.equal(byName.vaccins.required, false);
    assert.equal(byName.position.type, "geopoint");
    assert.deepEqual(byName.oedemes.relevant, [{ question: "age_mois", op: "gte", value: "6" }]);
    assert.deepEqual(checkForm({ questions: result.questions }), []);
  });

  it("accepte les alias français, les choix sans code et les noms manquants", () => {
    const result = questionsFromSheets([
      {
        name: "Feuil1",
        rows: [
          ["Question", "Type", "Choix", "Obligatoire"],
          ["Lieu de résidence", "choix unique", "Ville;Village", "non"],
          ["Âge", "nombre entier", "", "oui"],
          ["Commentaire", "", "", ""],
        ],
      },
    ]);
    assert.deepEqual(
      result.questions.map((q) => [q.name, q.type, q.required]),
      [
        ["lieu_de_residence", "select_one", false],
        ["age", "integer", true],
        ["commentaire", "text", false],
      ],
    );
    assert.deepEqual(result.questions[0].choices, [
      { value: "1", label: "Ville" },
      { value: "2", label: "Village" },
    ]);
  });
});

describe("import de questions : données et dictionnaire", () => {
  it("déduit une question par colonne d'un jeu de données", () => {
    const result = questionsFromSheets([
      {
        name: "data",
        rows: [
          ["id_enfant", "age_mois", "poids", "sexe", "date_visite"],
          ["E1", 12, 8.5, "F", "2026-01-03"],
          ["E2", 24, 11.2, "M", "2026-01-04"],
          ["E3", 36, 13.1, "F", "2026-01-05"],
          ["E4", 48, 15.0, "M", "2026-01-06"],
        ],
      },
    ]);
    assert.equal(result.source, "dataset");
    const byName = Object.fromEntries(result.questions.map((q) => [q.name, q]));
    assert.equal(byName.age_mois.type, "integer");
    assert.equal(byName.poids.type, "decimal");
    assert.equal(byName.sexe.type, "select_one");
    assert.deepEqual(byName.sexe.choices?.map((c) => c.value).sort(), ["F", "M"]);
    assert.equal(byName.date_visite.type, "date");
    assert.equal(byName.id_enfant.type, "text");
  });

  it("convertit un dictionnaire des variables", () => {
    const result = questionsFromCodebook([
      {
        name: "muac",
        label: "Périmètre brachial",
        type: "numeric",
        role: "Anthropometry",
        min: 60,
        max: 260,
        missingValues: [],
      },
      {
        name: "milieu",
        label: "Milieu",
        type: "categorical",
        role: "Demographic",
        missingValues: [],
        categories: ["urbain", "rural"],
      },
      { name: "_row", label: "", type: "id", role: "ID", missingValues: [] },
      {
        name: "2nd visite",
        label: "Deuxième visite",
        type: "date",
        role: "Other",
        missingValues: [],
      },
    ]);
    assert.deepEqual(
      result.questions.map((q) => [q.name, q.type, q.role]),
      [
        ["muac", "decimal", "Anthropometry"],
        ["milieu", "select_one", "Demographic"],
        ["deuxieme_visite", "date", "Other"],
      ],
    );
    assert.deepEqual([result.questions[0].min, result.questions[0].max], [60, 260]);
  });
});

describe("import de questions : fusion dans le brouillon", () => {
  const current: SurveyForm = {
    questions: [{ id: "a", name: "age", label: "Âge", type: "integer", required: true }],
  };
  const incoming = questionsFromSurvey({
    questions: [
      {
        id: "x",
        name: "age",
        label: "Âge (autre)",
        type: "integer",
        required: true,
      },
      {
        id: "y",
        name: "poids",
        label: "Poids",
        type: "decimal",
        required: true,
        relevant: [{ question: "age", op: "gt", value: "6" }],
      },
    ],
  }).questions;

  it("ajoute à la suite, renomme les doublons et suit les conditions", () => {
    const { form, renamed } = mergeImported(current, incoming, "append");
    assert.equal(renamed, 1);
    assert.deepEqual(
      form.questions.map((q) => q.name),
      ["age", "age_2", "poids"],
    );
    assert.deepEqual(form.questions[2].relevant, [{ question: "age_2", op: "gt", value: "6" }]);
    assert.notEqual(form.questions[1].id, "x");
  });

  it("remplace les questions actuelles", () => {
    const { form, renamed } = mergeImported(current, incoming, "replace");
    assert.equal(renamed, 0);
    assert.deepEqual(
      form.questions.map((q) => q.name),
      ["age", "poids"],
    );
  });
});

describe("expressions XLSForm", () => {
  it("contraintes", () => {
    assert.deepEqual(boundsFromConstraint(". >= 0 and . <= 120", "integer"), {
      min: 0,
      max: 120,
      complete: true,
    });
    assert.deepEqual(boundsFromConstraint(". > 0", "integer"), {
      min: 1,
      complete: true,
    });
    assert.deepEqual(boundsFromConstraint(". >= date('2020-01-01')", "date"), {
      min: "2020-01-01",
      complete: true,
    });
    assert.equal(boundsFromConstraint("regex(., '^[0-9]+$')", "integer").complete, false);
    assert.equal(boundsFromConstraint(". < 5 or . > 10", "decimal").complete, false);
  });

  it("conditions", () => {
    assert.deepEqual(conditionsFromRelevant("${a} != ''"), [{ question: "a", op: "answered" }]);
    assert.deepEqual(conditionsFromRelevant("(${a} = 'oui')"), [{ question: "a", op: "eq", value: "oui" }]);
    assert.deepEqual(conditionsFromRelevant("string-length(${a}) > 0"), [{ question: "a", op: "answered" }]);
    assert.equal(conditionsFromRelevant("not(selected(${a}, '1'))"), null);
    assert.equal(conditionsFromRelevant("${a} + ${b} > 3"), null);
  });
});

describe("XLSForm : questions à fichier joint (ADR 0034)", () => {
  it("image, signature, dessin, annotation, audio, vidéo, fichier ; background-audio ignoré", () => {
    const result = questionsFromSheets([
      {
        name: "survey",
        rows: [
          ["type", "name", "label", "appearance"],
          ["image", "photo_menage", "Photo du ménage", ""],
          ["image", "consentement", "Signature", "signature"],
          ["image", "croquis", "Plan du village", "draw"],
          ["image", "carte_vacc", "Entourer les vaccins", "annotate"],
          ["audio", "entretien", "Enregistrement", ""],
          ["video", "demo", "Vidéo", ""],
          ["file", "piece", "Pièce jointe", ""],
          ["background-audio", "fond", "", ""],
        ],
      },
    ]);
    assert.deepEqual(
      result.questions.map((q) => [q.name, q.type]),
      [
        ["photo_menage", "photo"],
        ["consentement", "signature"],
        ["croquis", "drawing"],
        ["carte_vacc", "annotate"],
        ["entretien", "audio"],
        ["demo", "video"],
        ["piece", "file"],
      ],
    );
    assert.deepEqual(result.warnings, []);
  });
});
