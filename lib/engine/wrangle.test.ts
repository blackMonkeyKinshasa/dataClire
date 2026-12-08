import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyPipeline, defaultRulesFromCodebook, detectOutliers } from "@/lib/engine/wrangle";
import type { CleaningRule, CodebookVariable, DataRow } from "@/types";

function row(id: number, values: Record<string, string | number | boolean | null>): DataRow {
  return { _id: id, _anomalies: [], _flags: [], ...values };
}

const codebook: CodebookVariable[] = [
  {
    name: "age",
    label: "Âge",
    type: "numeric",
    role: "Demographic",
    min: 0,
    max: 120,
    missingValues: [-99, 999],
  },
  {
    name: "consent",
    label: "Consentement",
    type: "binary",
    role: "Ethics",
    missingValues: [],
  },
];

describe("wrangle.applyPipeline", () => {
  it("recode les sentinelles en NA et signale hors plage", () => {
    const rules: CleaningRule[] = [
      {
        id: "r1",
        name: "Sentinelles âge",
        kind: "sentinel",
        targetVar: "age",
        action: "recode_missing",
        params: { values: [-99, 999] },
        active: true,
      },
      {
        id: "r2",
        name: "Plage âge",
        kind: "range",
        targetVar: "age",
        action: "flag",
        params: { min: 0, max: 120 },
        active: true,
      },
    ];
    const raw = [
      row(1, { age: -99, consent: 1 }),
      row(2, { age: 35, consent: 1 }),
      row(3, { age: 200, consent: 1 }),
    ];
    const out = applyPipeline(raw, codebook, rules, [], []);
    assert.equal(out.find((r) => r._id === 1)?.age, null);
    assert.equal(out.find((r) => r._id === 2)?.age, 35);
    assert.ok((out.find((r) => r._id === 3)?._anomalies.length ?? 0) > 0);
  });

  it("crée une règle obligatoire pour les identifiants", () => {
    const withId: CodebookVariable[] = [
      ...codebook,
      {
        name: "subject_id",
        label: "ID",
        type: "id",
        role: "ID",
        missingValues: [],
      },
    ];
    const rules = defaultRulesFromCodebook(withId);
    assert.ok(rules.some((rule) => rule.kind === "required" && rule.targetVar === "subject_id"));
  });

  it("signale les champs obligatoires vides", () => {
    const rules: CleaningRule[] = [
      {
        id: "req1",
        name: "ID obligatoire",
        kind: "required",
        targetVar: "consent",
        action: "flag",
        params: {},
        active: true,
      },
    ];
    const raw = [row(1, { age: 20, consent: 1 }), row(2, { age: 22, consent: null })];
    const out = applyPipeline(raw, codebook, rules, [], []);
    assert.equal(out.find((r) => r._id === 1)?._anomalies.length, 0);
    assert.ok((out.find((r) => r._id === 2)?._anomalies.length ?? 0) > 0);
    assert.ok(out.find((r) => r._id === 2)?._flags.includes("required:consent"));
  });

  it("exclut les lignes sans consentement", () => {
    const rules: CleaningRule[] = [
      {
        id: "c1",
        name: "Consentement",
        kind: "consent",
        targetVar: "consent",
        action: "drop",
        params: { equals: 0 },
        active: true,
      },
    ];
    const raw = [row(1, { age: 20, consent: 1 }), row(2, { age: 22, consent: 0 })];
    const out = applyPipeline(raw, codebook, rules, [], []);
    assert.equal(out.length, 1);
    assert.equal(out[0]._id, 1);
  });

  it("applique un patch cellule par _id avant les règles", () => {
    const rules = defaultRulesFromCodebook(codebook);
    const raw = [row(1, { age: -99, consent: 1 })];
    const out = applyPipeline(
      raw,
      codebook,
      rules,
      [],
      [
        {
          id: "p1",
          matchVar: "_id",
          matchValue: "1",
          setVar: "age",
          setValue: "42",
        },
      ],
    );
    assert.equal(out[0].age, 42);
  });
});

describe("wrangle.detectOutliers", () => {
  it("détecte un outlier IQR évident", () => {
    const rows = [
      row(1, { age: 10 }),
      row(2, { age: 11 }),
      row(3, { age: 12 }),
      row(4, { age: 13 }),
      row(5, { age: 1000 }),
    ];
    const flagged = detectOutliers(rows, "age", "iqr", 1.5);
    assert.ok(flagged.has(5));
    assert.equal(flagged.has(1), false);
  });
});

describe("wrangle — stabilité des identifiants et patches", () => {
  const dropConsent: CleaningRule = {
    id: "c1",
    name: "Consentement",
    kind: "consent",
    targetVar: "consent",
    action: "drop",
    params: { equals: 0 },
    active: true,
  };

  it("conserve le _id brut après suppression de lignes", () => {
    const raw = [
      row(1, { age: 20, consent: 1 }),
      row(2, { age: 22, consent: 0 }),
      row(3, { age: 30, consent: 1 }),
    ];
    const out = applyPipeline(raw, codebook, [dropConsent], [], []);
    assert.deepEqual(
      out.map((r) => r._id),
      [1, 3],
    );
  });

  it("une correction sur une ligne visible touche la bonne ligne brute malgré un drop", () => {
    const raw = [
      row(1, { age: 20, consent: 1 }),
      row(2, { age: 22, consent: 0 }),
      row(3, { age: 30, consent: 1 }),
    ];
    // L'utilisateur corrige la ligne affichée #3 (après exclusion de la ligne 2).
    const out = applyPipeline(raw, codebook, [dropConsent], [], [
      { id: "p", matchVar: "_id", matchValue: "3", setVar: "age", setValue: "31" },
    ]);
    assert.equal(out.find((r) => r._id === 3)?.age, 31);
    assert.equal(out.find((r) => r._id === 1)?.age, 20);
  });

  it("applique les patches dans l'ordre (le dernier gagne)", () => {
    const raw = [row(1, { age: 20, consent: 1 })];
    const out = applyPipeline(raw, codebook, [], [], [
      { id: "a", matchVar: "_id", matchValue: "1", setVar: "age", setValue: "40" },
      { id: "b", matchVar: "consent", matchValue: "1", setVar: "age", setValue: "50" },
      { id: "c", matchVar: "_id", matchValue: "1", setVar: "age", setValue: "60" },
    ]);
    assert.equal(out[0].age, 60);
    assert.ok(out[0]._flags.includes("patch:age"));
  });

  it("gère les patches chaînés sur une variable de correspondance", () => {
    const ids: CodebookVariable[] = [
      { name: "code", label: "Code", type: "id", role: "ID", missingValues: [] },
    ];
    const raw = [row(1, { code: "A" })];
    const out = applyPipeline(raw, ids, [], [], [
      { id: "1", matchVar: "code", matchValue: "A", setVar: "code", setValue: "B" },
      { id: "2", matchVar: "code", matchValue: "B", setVar: "code", setValue: "C" },
    ]);
    assert.equal(out[0].code, "C");
  });

  it("winsorise les outliers aux bornes IQR", () => {
    const raw = [10, 11, 12, 13, 1000].map((age, index) => row(index + 1, { age }));
    const out = applyPipeline(raw, [{ ...codebook[0], missingValues: [] }], [
      {
        id: "w",
        name: "Outliers",
        kind: "outlier_iqr",
        targetVar: "age",
        action: "winsorize",
        params: { k: 1.5 },
        active: true,
      },
    ]);
    // q1 = 11, q3 = 13 → borne haute = 16
    assert.equal(out.find((r) => r._id === 5)?.age, 16);
    assert.equal(out.find((r) => r._id === 1)?.age, 10);
  });

  it("ne modifie pas les lignes brutes", () => {
    const raw = [row(1, { age: -99, consent: 1 })];
    applyPipeline(raw, codebook, defaultRulesFromCodebook(codebook), [], []);
    assert.equal(raw[0].age, -99);
    assert.deepEqual(raw[0]._flags, []);
  });
});
