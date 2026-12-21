import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cancelCorrection, markForResend, reopenForCorrection, unchangedCorrection } from "@/lib/collect/client/resend";
import type { LocalRecord } from "@/lib/collect/client/db";

const sent: LocalRecord = {
  id: "50000000-0000-4000-8000-000000000001",
  surveyId: "s",
  version: 1,
  answers: { taille: 4, nom: "Awa" },
  startedAt: "2026-12-14T10:00:00.000Z",
  updatedAt: "2026-12-14T10:05:00.000Z",
  completedAt: "2026-12-14T10:05:00.000Z",
  checksum: "a".repeat(64),
  status: "sent",
  sentAt: "2026-12-14T11:00:00.000Z",
  serverStatus: "stored",
  revision: 1,
  attempts: 1,
  enumeratorId: "e",
};

describe("renvoi d'une fiche envoyée", () => {
  it("renvoyer telle quelle : même identifiant et même empreinte", () => {
    const again = markForResend(sent);
    assert.equal(again.status, "ready");
    assert.equal(again.id, sent.id);
    assert.equal(again.checksum, sent.checksum);
    assert.equal(markForResend({ ...sent, status: "draft" }).status, "draft", "seulement une fiche envoyée");
  });

  it("corriger : la version confirmée est mise de côté, puis restaurée si on annule", () => {
    const open = reopenForCorrection(sent);
    assert.equal(open.status, "draft");
    assert.equal(open.id, sent.id, "même fiche : pas de doublon");
    assert.deepEqual(open.sentVersion?.answers, sent.answers);
    const edited = { ...open, answers: { ...open.answers, taille: 5 }, checksum: undefined, completedAt: undefined };
    assert.equal(unchangedCorrection(edited), false);
    const back = cancelCorrection(edited);
    assert.equal(back.status, "sent");
    assert.deepEqual(back.answers, sent.answers);
    assert.equal(back.checksum, sent.checksum);
    assert.equal(back.sentVersion, undefined);
  });

  it("correction sans changement : reconnue (ordre des réponses indifférent)", () => {
    const open = reopenForCorrection(sent);
    assert.equal(unchangedCorrection({ ...open, answers: { nom: "Awa", taille: 4 } }), true);
    assert.equal(unchangedCorrection(sent), false, "pas de correction en cours");
  });
});
