import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appendChoices, choicesFromColumn, parseChoiceText, sheetColumns } from "./choice-import";

const pairs = (text: string) => parseChoiceText(text).choices.map((choice) => `${choice.value}=${choice.label}`);

describe("réponses importées d'un texte", () => {
  it("une par ligne, numérotées dans l'ordre", () => {
    assert.deepEqual(pairs("Oui\nNon\nNe sait pas\n"), ["1=Oui", "2=Non", "3=Ne sait pas"]);
  });

  it("une seule ligne séparée par point-virgule, virgule ou barre", () => {
    assert.deepEqual(pairs("Puits;Forage;Rivière"), ["1=Puits", "2=Forage", "3=Rivière"]);
    assert.deepEqual(pairs("Puits, Forage, Rivière"), ["1=Puits", "2=Forage", "3=Rivière"]);
    assert.deepEqual(pairs("1=Oui;0=Non"), ["1=Oui", "0=Non"]);
  });

  it("codes donnés : =, tabulation, deux-points, point-virgule, virgule, tiret", () => {
    assert.deepEqual(pairs("1=Oui\n2: Non\n3;Peut-être\n4\tPlus tard\n5, Jamais\n6 - Refus"), [
      "1=Oui",
      "2=Non",
      "3=Peut-être",
      "4=Plus tard",
      "5=Jamais",
      "6=Refus",
    ]);
    assert.deepEqual(pairs("M=Masculin\nF=Féminin"), ["M=Masculin", "F=Féminin"]);
  });

  it("un texte avec deux-points ou virgule n'est pas pris pour un code", () => {
    assert.deepEqual(pairs("Autre : préciser\nEau, assainissement\nÉlectricité"), ["1=Autre : préciser", "2=Eau, assainissement", "3=Électricité"]);
  });

  it("Markdown : titres ignorés, puces, cases, listes numérotées, gras, tableaux", () => {
    const md = ["# Source d'eau", "", "- **Robinet**", "* Puits protégé", "- [ ] Rivière", "", "## Autre liste", "1. Oui", "2) Non"].join("\n");
    assert.deepEqual(pairs(md), ["3=Robinet", "4=Puits protégé", "5=Rivière", "1=Oui", "2=Non"]);
    const table = "| Code | Libellé |\n| --- | --- |\n| 1 | Oui |\n| 2 | Non |";
    assert.deepEqual(pairs(table), ["1=Oui", "2=Non"]);
  });

  it("doublons retirés (majuscules et accents ignorés), codes en double aussi", () => {
    const parsed = parseChoiceText("Électricité\nelectricite\nGaz\n1=Bois\n1=Charbon");
    assert.deepEqual(
      parsed.choices.map((choice) => choice.label),
      ["Électricité", "Gaz", "Bois"],
    );
    assert.equal(parsed.skipped, 2);
  });

  it("codes manquants numérotés après les codes donnés", () => {
    assert.deepEqual(pairs("1=Oui\nNon\n5=Refus\nNe sait pas"), ["1=Oui", "6=Non", "5=Refus", "7=Ne sait pas"]);
  });
});

describe("réponses tirées d'une colonne", () => {
  const rows = [
    ["id", "code_eau", "source_eau", "equipements"],
    ["1", "3", "Rivière", "Radio;Télévision"],
    ["2", "1", "Robinet", "Radio"],
    ["3", "3", "Rivière", ""],
    ["4", "2", "Puits", "Vélo|Moto"],
  ];

  it("colonnes proposées avec leurs valeurs différentes", () => {
    assert.deepEqual(
      sheetColumns(rows).map((column) => `${column.name}:${column.distinct}`),
      ["id:4", "code_eau:3", "source_eau:3", "equipements:3"],
    );
  });

  it("valeurs différentes dans l'ordre d'apparition, codes d'une autre colonne", () => {
    assert.deepEqual(
      choicesFromColumn(rows, 2).choices.map((choice) => `${choice.value}=${choice.label}`),
      ["1=Rivière", "2=Robinet", "3=Puits"],
    );
    assert.deepEqual(
      choicesFromColumn(rows, 2, 1).choices.map((choice) => `${choice.value}=${choice.label}`),
      ["3=Rivière", "1=Robinet", "2=Puits"],
    );
  });

  it("cellules de choix multiples découpées", () => {
    assert.deepEqual(
      choicesFromColumn(rows, 3).choices.map((choice) => choice.label),
      ["Radio", "Télévision", "Vélo", "Moto"],
    );
  });
});

describe("ajout à la suite", () => {
  it("réponses vides par défaut remplacées, textes déjà présents ignorés, codes sans collision", () => {
    const current = [
      { value: "1", label: "Oui" },
      { value: "2", label: "" },
    ];
    const merged = appendChoices(current, [
      { value: "1", label: "oui" },
      { value: "1", label: "Non" },
      { value: "2", label: "Ne sait pas" },
    ]);
    assert.deepEqual(
      merged.choices.map((choice) => `${choice.value}=${choice.label}`),
      ["1=Oui", "2=Non", "3=Ne sait pas"],
    );
    assert.equal(merged.skipped, 1);
  });
});
