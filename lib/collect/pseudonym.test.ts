import { test } from "node:test";
import assert from "node:assert/strict";
import { PSEUDONYM_PATTERN, dataLabel, newPseudonym, withPseudonyms } from "./pseudonym";
import { submissionsTable } from "./to-project";
import type { Submission } from "./types";
import type { Question } from "./form";
import { cellOf } from "@/lib/engine/table";

test("pseudonyme : ENQ-XXXX ou SUP-XXXX, alphabet sans caractères ambigus", () => {
  for (let i = 0; i < 200; i++) {
    const value = newPseudonym(i % 2 ? "supervisor" : "enumerator");
    assert.match(value, PSEUDONYM_PATTERN);
    assert.ok(!/[01OIL]/.test(value.slice(4)));
  }
  assert.ok(newPseudonym("supervisor").startsWith("SUP-"));
});

test("pseudonyme : jamais un pseudonyme déjà pris", () => {
  // Tirage truqué : le premier candidat est pris, le second est libre.
  const draws = [new Uint8Array([0, 0, 0, 0]), new Uint8Array([1, 1, 1, 1])];
  const value = newPseudonym("enumerator", ["enq-2222"], () => draws.shift()!);
  assert.equal(value, "ENQ-3333");
  assert.throws(() => newPseudonym("enumerator", ["ENQ-2222"], () => new Uint8Array([0, 0, 0, 0])), /pseudonym_exhausted/);
});

test("pseudonymes : seuls les enquêteurs sans pseudonyme en reçoivent un", () => {
  const list = [
    { id: "a", name: "Awa", pseudonym: "ENQ-K7M4" },
    { id: "b", name: "Bola" },
  ];
  const { list: next, changed } = withPseudonyms(list);
  assert.equal(changed, true);
  assert.equal(next[0].pseudonym, "ENQ-K7M4");
  assert.match(next[1].pseudonym!, PSEUDONYM_PATTERN);
  assert.notEqual(next[1].pseudonym, "ENQ-K7M4");
  assert.equal(withPseudonyms(next).changed, false);
});

test("données importées : la colonne enquêteur porte le pseudonyme, jamais le nom", () => {
  const submission: Submission = {
    id: "s1",
    surveyId: "v",
    version: 1,
    enumeratorId: "a",
    answers: { age: 24 },
    startedAt: "2026-12-01T08:00:00Z",
    completedAt: "2026-12-01T08:20:00Z",
    receivedAt: "2026-12-01T09:00:00Z",
    checksum: "x",
    status: "ok",
  };
  const question = { id: "q1", name: "age", label: "Âge", type: "integer", required: false } as Question;
  const table = submissionsTable([question], [submission], { a: "ENQ-K7M4" });
  assert.equal(cellOf(table.columns._enumerator, 0), "ENQ-K7M4");
  assert.equal(dataLabel({}, "a"), "a");
  assert.equal(table.columns._supervisor, undefined, "sans équipes : pas de colonne _supervisor");
  // Équipes (ADR 0019) : pseudonyme du superviseur, vide pour un enquêteur sans équipe.
  const teams = submissionsTable([question], [submission, { ...submission, id: "s2", enumeratorId: "b" }], { a: "ENQ-K7M4", b: "ENQ-AB23" }, { a: "SUP-Q7RT" });
  assert.equal(cellOf(teams.columns._supervisor, 0), "SUP-Q7RT");
  assert.equal(cellOf(teams.columns._supervisor, 1), null);
});
