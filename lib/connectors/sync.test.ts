import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decryptText, encryptText, generateDeviceKey } from "@/lib/connectors/credentials";
import { anchorRowPatches, mergeSyncedTable, submissionKey } from "@/lib/connectors/sync";
import { matrixToTable } from "@/lib/engine/parse";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { applyPipelineToTable } from "@/lib/engine/wrangle";
import { setLocale } from "@/lib/i18n";
import { createSampleProject } from "@/lib/sample-data";
import type { Project } from "@/types";

const headers = ["uuid", "poids_g", "age_mois"];

function projectFrom(body: unknown[][], extra: Partial<Project> = {}): Project {
  const base = createSampleProject();
  const raw = matrixToTable(headers, body);
  return {
    ...base,
    raw,
    codebook: inferCodebookFromTable(raw),
    patches: [],
    derived: [],
    transforms: [],
    remote: { provider: "kobo", server: "https://kf.kobotoolbox.org", formId: "aX1", formName: "Dépistage", auto: false, intervalMin: 15 },
    ...extra,
  };
}

describe("synchronisation Kobo / ODK", () => {
  it("reconnaît l'identifiant de soumission Kobo et ODK", () => {
    assert.equal(submissionKey(["a", "uuid"]), "uuid");
    assert.equal(submissionKey(["instance_id", "x"]), "instance_id");
    assert.equal(submissionKey(["x"]), undefined);
  });

  it("rattache les corrections de la Matrice à l'uuid, même si l'ordre change", () => {
    setLocale("fr");
    const project = projectFrom(
      [
        ["u-1", "11900", "24"],
        ["u-2", "9800", "30"],
      ],
      { patches: [{ id: "p1", matchVar: "_id", matchValue: "2", setVar: "age_mois", setValue: "31" }] },
    );
    // Le serveur renvoie les réponses dans un autre ordre, avec une nouvelle.
    const server = matrixToTable(headers, [
      ["u-3", "10100", "12"],
      ["u-2", "9800", "30"],
      ["u-1", "11900", "24"],
    ]);
    const outcome = mergeSyncedTable(project, server, "2026-12-13T10:00:00.000Z");
    assert.ok(outcome.ok);
    assert.equal(outcome.added, 1);
    assert.equal(outcome.removed, 0);
    assert.deepEqual(outcome.project.patches?.[0], { id: "p1", matchVar: "uuid", matchValue: "u-2", setVar: "age_mois", setValue: "31" });
    assert.equal(outcome.project.remote?.lastAdded, 1);
    assert.equal(outcome.project.dataset.rowCount, 3);
    assert.match(outcome.project.auditLog[0].details, /\+1 nouvelle/);

    const rows = applyPipelineToTable(outcome.project.raw, outcome.project);
    assert.equal(Number(rows.find((row) => row.uuid === "u-2")?.age_mois), 31);
    assert.equal(Number(rows.find((row) => row.uuid === "u-1")?.age_mois), 24);
  });

  it("ajoute au dictionnaire les colonnes apparues dans le formulaire", () => {
    const project = projectFrom([["u-1", "11900", "24"]]);
    const server = matrixToTable([...headers, "muac_mm"], [["u-1", "11900", "24", "125"]]);
    const outcome = mergeSyncedTable(project, server, "2026-12-13T10:00:00.000Z");
    assert.ok(outcome.ok);
    assert.deepEqual(outcome.newColumns, ["muac_mm"]);
    assert.ok(outcome.project.codebook.some((variable) => variable.name === "muac_mm"));
  });

  it("compte les réponses retirées du serveur", () => {
    const project = projectFrom([
      ["u-1", "1", "24"],
      ["u-2", "2", "30"],
    ]);
    const outcome = mergeSyncedTable(project, matrixToTable(headers, [["u-2", "2", "30"]]), "2026-12-13T10:00:00.000Z");
    assert.ok(outcome.ok);
    assert.equal(outcome.removed, 1);
    assert.equal(outcome.added, 0);
  });

  it("refuse un projet fusionné", () => {
    const project = projectFrom([["u-1", "1", "24"]], { joins: [{} as never] });
    assert.deepEqual(mergeSyncedTable(project, project.raw, "x"), { ok: false, reason: "joined" });
  });

  it("anchorRowPatches laisse les corrections déjà rattachées à un identifiant", () => {
    const raw = matrixToTable(headers, [["u-1", "1", "24"]]);
    const patch = { id: "p", matchVar: "child_id", matchValue: "C9", setVar: "age_mois", setValue: "12" };
    assert.deepEqual(anchorRowPatches([patch], raw, "uuid"), [patch]);
  });
});

describe("jeton chiffré sur l'ordinateur", () => {
  it("chiffre puis déchiffre ; le texte stocké ne contient pas le jeton", async () => {
    const key = await generateDeviceKey();
    const secret = JSON.stringify({ server: "https://kf.kobotoolbox.org", token: "abc123-secret" });
    const sealed = await encryptText(key, secret);
    assert.ok(!sealed.includes("abc123"));
    assert.equal(await decryptText(key, sealed), secret);
    // IV aléatoire : deux chiffrements du même jeton diffèrent.
    assert.notEqual(await encryptText(key, secret), sealed);
  });

  it("autre clé (autre ordinateur) ou texte altéré : rien n'est déchiffré", async () => {
    const sealed = await encryptText(await generateDeviceKey(), "jeton");
    assert.equal(await decryptText(await generateDeviceKey(), sealed), null);
    const parsed = JSON.parse(sealed);
    parsed.data = parsed.data.slice(0, -4) + "AAAA";
    assert.equal(await decryptText(await generateDeviceKey(), JSON.stringify(parsed)), null);
    assert.equal(await decryptText(await generateDeviceKey(), "pas du json"), null);
  });

  it("la clé de l'appareil n'est pas exportable", async () => {
    const key = await generateDeviceKey();
    assert.equal(key.extractable, false);
    await assert.rejects(crypto.subtle.exportKey("raw", key));
  });
});
