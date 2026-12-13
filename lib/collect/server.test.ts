import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { newSubmissionId, submissionChecksum, type SurveyForm } from "@/lib/collect/form";
import type { OutgoingSubmission } from "@/lib/collect/types";

let dir = "";

const form: SurveyForm = {
  questions: [
    { id: "1", name: "child_id", label: "Identifiant", type: "text", required: true },
    { id: "2", name: "age_mois", label: "Âge", type: "integer", required: true, min: 6, max: 59 },
  ],
};

function outgoing(surveyId: string, answers: Record<string, string | number>, version = 1): OutgoingSubmission {
  const base = { id: newSubmissionId(), surveyId, version, answers, startedAt: "2026-03-01T09:00:00Z", completedAt: "2026-03-01T09:05:00Z" };
  return { ...base, checksum: submissionChecksum(base) };
}

describe("collecte : serveur local", () => {
  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "dataclira-collect-"));
    process.env.COLLECT_DATA_DIR = dir;
  });
  after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("organisation, enquête, enquêteur, réception des fiches sans perte ni doublon", async () => {
    const service = await import("@/lib/collect/server/service");
    const auth = await import("@/lib/collect/server/auth");
    const { getCollectStore } = await import("@/lib/collect/server/store");

    await assert.rejects(service.setupOrganisation({ name: "ONG", supervisorName: "Superviseur", password: "court" }), /weak_password/);
    const org = await service.setupOrganisation({ name: "ONG", supervisorName: "Superviseur", password: "un-mot-de-passe-long" });
    await assert.rejects(service.setupOrganisation({ name: "X", supervisorName: "Y", password: "un-autre-mot-de-passe" }), /already_configured/);
    assert.equal(await auth.verifyPassword("un-mot-de-passe-long", org.passwordHash), true);
    assert.equal(await auth.verifyPassword("faux-mot-de-passe", org.passwordHash), false);
    // Le mot de passe n'est jamais écrit en clair.
    assert.doesNotMatch(await fs.readFile(path.join(dir, "organisation.json"), "utf8"), /un-mot-de-passe-long/);

    const survey = await service.createSurvey({ title: "Dépistage", draft: form });
    await assert.rejects(service.publishSurvey(survey.id).then(() => service.publishSurvey(survey.id)), /nothing_to_publish/);
    const published = (await service.requireSurvey(survey.id));
    assert.equal(published.status, "open");
    assert.equal(published.versions.length, 1);

    const { enumerator, code } = await service.createEnumerator({ name: "Awa", surveyIds: [survey.id, "inconnue"] });
    assert.deepEqual(enumerator.surveyIds, [survey.id]);
    assert.doesNotMatch(await fs.readFile(path.join(dir, "enumerators.json"), "utf8"), new RegExp(code.replace(/-/g, "")));
    const found = await service.findEnumeratorByCode(code.toLowerCase().replace(/-/g, " "));
    assert.equal(found?.id, enumerator.id);
    assert.equal(await service.findEnumeratorByCode("AAAA-BBBB-CCCC"), null);

    const good = outgoing(survey.id, { child_id: "A1", age_mois: 24 });
    const outOfRange = outgoing(survey.id, { child_id: "A2", age_mois: 70 });
    const tampered = { ...outgoing(survey.id, { child_id: "A3", age_mois: 12 }), answers: { child_id: "A3", age_mois: 13 } };
    const acks = await service.receiveSubmissions(found!, [good, outOfRange, tampered]);
    assert.deepEqual(acks.map((ack) => ack.status), ["stored", "review", "rejected"]);
    assert.equal(acks[2].reason, "checksum");

    // Renvoi après coupure réseau : rien en double.
    const again = await service.receiveSubmissions(found!, [good]);
    assert.deepEqual(again.map((ack) => ack.status), ["duplicate"]);
    // Même identifiant, contenu différent : conflit, refusé (la fiche reste sur le téléphone).
    const conflict = { ...good, answers: { child_id: "A1", age_mois: 25 } };
    conflict.checksum = submissionChecksum(conflict);
    assert.deepEqual((await service.receiveSubmissions(found!, [conflict])).map((ack) => ack.reason), ["conflict"]);

    const data = await service.surveyData(survey.id);
    assert.equal(data.submissions.length, 2);
    assert.equal(data.submissions[1].status, "review");
    assert.deepEqual(data.submissions[1].issues, [{ question: "age_mois", issue: "above_max" }]);

    // Une ligne abîmée (coupure pendant l'écriture) n'empêche pas de lire les autres.
    await fs.appendFile(path.join(dir, "submissions", `${survey.id}.jsonl`), '{"id":"coupé');
    const store = getCollectStore();
    assert.equal((await store.listSubmissions(survey.id)).length, 2);

    // Enquête fermée : les fiches saisies avant arrivent quand même, à vérifier.
    await service.updateSurvey(survey.id, { status: "closed" });
    const late = await service.receiveSubmissions(found!, [outgoing(survey.id, { child_id: "A9", age_mois: 30 })]);
    assert.deepEqual(late.map((ack) => ack.status), ["review"]);

    // Enquête non attribuée : refusée.
    const other = await service.createSurvey({ title: "Autre", draft: form });
    assert.deepEqual((await service.receiveSubmissions(found!, [outgoing(other.id, { child_id: "Z", age_mois: 10 })])).map((ack) => ack.reason), ["not_assigned"]);
  });

  it("jetons : signés, invalidés quand l'accès est retiré ou le code renouvelé", async () => {
    const service = await import("@/lib/collect/server/service");
    const auth = await import("@/lib/collect/server/auth");
    const { NextRequest } = await import("next/server");
    const { enumerator } = await service.createEnumerator({ name: "Moussa" });
    const record = (await (await import("@/lib/collect/server/store")).getCollectStore().listEnumerators()).find((item) => item.id === enumerator.id)!;
    const token = await auth.enumeratorToken(record);
    const request = (value: string) => new NextRequest("http://localhost/api/collect/field/forms", { headers: { authorization: `Bearer ${value}` } });
    assert.equal((await auth.currentEnumerator(request(token)))?.id, enumerator.id);
    assert.equal(await auth.currentEnumerator(request(`${token.slice(0, -2)}xx`)), null);
    const [body] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), sub: "enq_autre" })).toString("base64url");
    assert.equal(await auth.currentEnumerator(request(`${forged}.${token.split(".")[1]}`)), null);

    await service.updateEnumerator(enumerator.id, { newCode: true });
    assert.equal(await auth.currentEnumerator(request(token)), null);
  });

  it("limite les tentatives de connexion", async () => {
    const auth = await import("@/lib/collect/server/auth");
    auth.resetAttempts();
    for (let i = 0; i < 8; i++) auth.recordFailure("test:ip");
    assert.equal(auth.attemptAllowed("test:ip"), false);
    auth.recordSuccess("test:ip");
    assert.equal(auth.attemptAllowed("test:ip"), true);
  });

  it("importe la sauvegarde d'un téléphone sans doublon ni fiche modifiée", async () => {
    const service = await import("@/lib/collect/server/service");
    const survey = await service.createSurvey({ title: "Sauvegarde", draft: form });
    await service.publishSurvey(survey.id);
    const { enumerator } = await service.createEnumerator({ name: "Fatou", surveyIds: [survey.id] });
    const first = outgoing(survey.id, { child_id: "B1", age_mois: 20 });
    const record = (await (await import("@/lib/collect/server/store")).getCollectStore().listEnumerators()).find((item) => item.id === enumerator.id)!;
    await service.receiveSubmissions(record, [first]);
    // L'enquête n'est plus attribuée : le superviseur peut quand même importer.
    await service.updateEnumerator(enumerator.id, { surveyIds: [] });
    const tampered = { ...outgoing(survey.id, { child_id: "B3", age_mois: 12 }), answers: { child_id: "B3", age_mois: 14 } };
    const backup = {
      kind: "dataclira-collect-backup",
      enumerator: { id: enumerator.id, name: "Fatou" },
      records: [
        { ...first, status: "sent", enumeratorId: enumerator.id },
        { ...outgoing(survey.id, { child_id: "B2", age_mois: 30 }), status: "ready", enumeratorId: enumerator.id },
        { ...tampered, status: "ready", enumeratorId: enumerator.id },
        { id: newSubmissionId(), surveyId: survey.id, version: 1, answers: {}, status: "draft", enumeratorId: enumerator.id },
        { ...outgoing(survey.id, { child_id: "X", age_mois: 30 }), status: "ready", enumeratorId: "enq_autre" },
      ],
    };
    const result = await service.importBackup(backup);
    assert.equal(result.stored, 1);
    assert.equal(result.duplicate, 1);
    assert.equal(result.drafts, 1);
    assert.deepEqual(result.rejected.map((item) => item.reason), ["checksum"]);
    assert.equal((await service.surveyData(survey.id)).submissions.length, 2);
    await assert.rejects(service.importBackup({ kind: "autre" }), /bad_backup/);
  });
});
