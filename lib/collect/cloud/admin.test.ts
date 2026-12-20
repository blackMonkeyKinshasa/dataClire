import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { draftDiffers, enumeratorFromRow, surveyFromRow, toApiError } from "@/lib/collect/cloud/admin";
import { submissionElement } from "@/lib/collect/cloud/payload";
import { formSignature, submissionChecksum, type SurveyForm } from "@/lib/collect/form";

const form: SurveyForm = { questions: [{ id: "q1", name: "age", label: "Âge", type: "integer", required: true, min: 6, max: 59 }] };

test("payload envoyé = texte haché par le téléphone (même empreinte que la base)", () => {
  const item = { id: "5b0c1c8e-8f2a-4b39-9d55-0d7f1d1b2a10", surveyId: "s", version: 2, answers: { b: "é", a: 3 }, startedAt: "2026-12-16T08:00:00Z", completedAt: "2026-12-16T08:05:00Z" };
  const checksum = submissionChecksum(item);
  const element = submissionElement(item, checksum);
  assert.equal(createHash("sha256").update(element.payload, "utf8").digest("hex"), checksum);
  assert.deepEqual(JSON.parse(element.payload).answers, { a: 3, b: "é" });
  assert.deepEqual(element.issues, []);
});

test("brouillon modifié : comparé à la signature de la dernière version", () => {
  assert.equal(draftDiffers(form, []), true);
  assert.equal(draftDiffers(form, [{ version: 1, signature: "x" }, { version: 2, signature: formSignature(form) }]), false);
  assert.equal(draftDiffers(form, [{ version: 2, signature: formSignature(form) }, { version: 3, signature: "x" }]), true);
});

test("lignes Supabase → objets des écrans", () => {
  const survey = surveyFromRow({
    id: "s", org_id: "o", title: "T", description: "", status: "open", draft: form, created_at: "c", updated_at: "u",
    survey_versions: [
      { version: 2, definition: form, signature: "b", published_at: "p2" },
      { version: 1, definition: { questions: [] }, signature: "a", published_at: "p1" },
    ],
  });
  assert.deepEqual(survey.versions.map((v) => v.version), [1, 2]);
  assert.equal(survey.versions[1].form, form);
  const agent = enumeratorFromRow({
    id: "a", display_name: "Awa", pseudonym: "ENQ-7K2M", phone: null, code_hint: "7K", revoked_at: "r", last_seen_at: null, created_at: "c",
    survey_assignments: [{ survey_id: "s" }],
  });
  assert.deepEqual(agent, { id: "a", name: "Awa", pseudonym: "ENQ-7K2M", phone: undefined, surveyIds: ["s"], active: false, createdAt: "c", codeHint: "7K", lastSeenAt: undefined });
});

test("erreurs Postgres → codes de l'interface", () => {
  assert.equal(toApiError({ code: "P0002", message: "Enquête introuvable" }).code, "not_found");
  assert.equal(toApiError({ code: "42501", message: "x" }).code, "forbidden");
  assert.equal(toApiError({ code: "22023", message: "Enquête fermée : la rouvrir avant de publier" }).code, "survey_closed");
  assert.equal(toApiError({ code: "22023", message: "Publier une version avant d'ouvrir l'enquête" }).code, "not_published");
  assert.equal(toApiError({ message: "TypeError: Failed to fetch" }).code, "network");
});

test("espace proposé : jamais une organisation à créer d'office (ADR 0020)", async () => {
  const { orgSlug, suggestedOrg } = await import("@/lib/collect/cloud/orgs");
  const personal = { id: "p", name: "Espace personnel", kind: "personal" as const };
  const team = { id: "t", name: "INRB", kind: "team" as const };
  assert.equal(suggestedOrg([personal, team], "inrb"), "t");
  assert.equal(suggestedOrg([personal, team], "Université de Kinshasa"), "t");
  assert.equal(suggestedOrg([personal], "Université de Kinshasa"), "p", "seul : l'espace personnel, pas d'organisation créée");
  assert.equal(suggestedOrg([personal], ""), "p");
  assert.match(orgSlug("Université de Kinshasa — Labo"), /^universite-de-kinshasa-labo-[0-9a-f]{6}$/);
  assert.match(orgSlug("—"), /^org-[0-9a-f]{6}$/);
});
