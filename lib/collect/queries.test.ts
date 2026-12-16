import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activeQuery, correctedFields, effectiveAnswers, withCorrections } from "@/lib/collect/queries";
import type { Submission, SubmissionQuery } from "@/lib/collect/types";

function query(partial: Partial<SubmissionQuery>): SubmissionQuery {
  return {
    id: "q",
    submissionId: "s1",
    fields: ["age"],
    message: "?",
    agentId: "a",
    status: "open",
    corrections: {},
    responseNote: "",
    answeredBy: null,
    answeredAt: null,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:00:00Z",
    resolvedAt: null,
    ...partial,
  };
}

describe("demandes de correction", () => {
  it("applique seulement les corrections validées, dans l'ordre de validation", () => {
    const queries = [
      query({ id: "2", status: "accepted", corrections: { age: 26 }, resolvedAt: "2026-12-16T12:00:00Z" }),
      query({ id: "1", status: "accepted", corrections: { age: 25, poids: 9 }, resolvedAt: "2026-12-16T11:00:00Z" }),
      query({ id: "3", status: "answered", corrections: { age: 99 } }),
      query({ id: "4", status: "cancelled", corrections: { poids: 1 } }),
    ];
    assert.deepEqual(effectiveAnswers({ age: 240, poids: 12, nom: "x" }, queries), { age: 26, poids: 9, nom: "x" });
    assert.deepEqual([...correctedFields(queries)].toSorted(), ["age", "poids"]);
  });

  it("trouve la demande en cours et laisse la fiche d'origine intacte", () => {
    assert.equal(activeQuery([query({ id: "a", status: "accepted" }), query({ id: "b", status: "answered" })])?.id, "b");
    assert.equal(activeQuery([query({ status: "cancelled" })]), undefined);
    const submission = { id: "s1", answers: { age: 240 } } as unknown as Submission;
    const [fixed] = withCorrections([submission], [query({ status: "accepted", corrections: { age: 24 }, resolvedAt: "x" })]);
    assert.equal(fixed.answers.age, 24);
    assert.equal(submission.answers.age, 240);
  });
});
