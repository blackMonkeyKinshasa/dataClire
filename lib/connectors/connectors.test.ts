import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { columnNames, submissionsToMatrix } from "@/lib/connectors/records";
import { guardedFetch } from "@/lib/connectors/guarded-fetch";
import * as XLSX from "xlsx";
import { questionsFromSheets } from "@/lib/collect/import-questions";
import { koboContentToSheets } from "@/lib/connectors/form-definition";
import { checkServer, fetchFormDefinition, fetchSubmissions, isPrivateAddress, listForms } from "@/lib/connectors/server";
import { matrixToTable } from "@/lib/engine/parse";
import { cellOf } from "@/lib/engine/table";

/** Faux serveur : répond selon l'URL, enregistre les appels. */
function fakeFetch(routes: Record<string, unknown>, status = 200) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!key) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { impl, calls };
}

// IP littérale publique : pas de résolution DNS pendant les tests.
const SERVER = "https://93.184.216.34";

describe("connecteurs Kobo / ODK : mise à plat", () => {
  it("Kobo : groupes mis à plat, métadonnées retirées, groupe répété compté", () => {
    const matrix = submissionsToMatrix(
      [
        {
          _id: 101,
          _uuid: "a-1",
          _submission_time: "2026-03-07T10:00:00",
          "identification/child_id": "ENF-001",
          "identification/age_mois": "24",
          "mesures/pb_mm": "131",
          "formhub/uuid": "x",
          "meta/instanceID": "uuid:a-1",
          _attachments: [],
          _geolocation: [null, null],
          _validation_status: {},
          visites: [{ "visites/poids": "9.1" }, { "visites/poids": "9.4" }],
        },
      ],
      "kobo",
    );
    assert.deepEqual(matrix.headers, ["_id", "_uuid", "_submission_time", "child_id", "age_mois", "pb_mm", "visites_count"]);
    // Les nombres envoyés en texte par Kobo redeviennent des nombres à l'import.
    const table = matrixToTable(matrix.headers, matrix.body);
    assert.equal(cellOf(table.columns.age_mois, 0), 24);
    assert.equal(matrix.body[0][4], "24");
    assert.equal(matrix.body[0][6], 2);
  });

  it("ODK : champs système renommés, liens OData ignorés", () => {
    const matrix = submissionsToMatrix(
      [
        {
          __id: "uuid:b-2",
          __system: { submissionDate: "2026-03-08T09:00:00Z", submitterName: "Agent 3", reviewState: null, deviceId: "d" },
          meta: { instanceID: "uuid:b-2" },
          enfant: { sexe: "F", pb_mm: 112 },
          "visites@odata.navigationLink": "Submissions('uuid:b-2')/visites",
        },
      ],
      "odk",
    );
    assert.deepEqual(matrix.headers, ["instance_id", "_submission_time", "_submitted_by", "_review_state", "sexe", "pb_mm"]);
    assert.deepEqual(matrix.body[0].slice(4), ["F", 112]);
  });

  it("noms de colonnes : chemin complet seulement en cas de doublon", () => {
    assert.deepEqual(columnNames(["a/age", "b/age", "c/sexe"]), ["a_age", "b_age", "sexe"]);
  });
});

describe("connecteurs Kobo / ODK : relais", () => {
  it("refuse localhost, réseaux internes et HTTP simple", async () => {
    for (const server of ["http://localhost:3000", "https://127.0.0.1", "https://10.0.0.5", "https://192.168.1.10", "https://[::1]", "https://odk.local", "http://kf.kobotoolbox.org"]) {
      await assert.rejects(checkServer(server, false), (error: Error) => ["blocked_server", "invalid_server"].includes(error.message), server);
    }
    assert.ok(isPrivateAddress("172.20.1.1"));
    assert.ok(!isPrivateAddress("93.184.216.34"));
    // Formes IPv6 qui cachent une adresse interne (le navigateur réécrit
    // [::ffff:127.0.0.1] en [::ffff:7f00:1]).
    for (const ip of ["::ffff:7f00:1", "::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "64:ff9b::a00:1", "2002:c0a8:101::1", "fd12::1", "fe80::1", "2001:db8::1", "::", "::1"]) {
      assert.ok(isPrivateAddress(ip), ip);
    }
    for (const ip of ["198.18.0.1", "192.0.2.10", "203.0.113.5", "240.0.0.1"]) assert.ok(isPrivateAddress(ip), ip);
    assert.ok(!isPrivateAddress("2606:4700::1111"));
    assert.ok(!isPrivateAddress("::ffff:5db8:d822"));
    assert.equal(await checkServer("93.184.216.34", false), SERVER);
    // Réseau local explicitement autorisé (ODK sur le réseau du projet).
    assert.equal(await checkServer("http://192.168.1.10:8080", true), "http://192.168.1.10:8080");
  });

  it("Kobo : liste des formulaires déployés et import paginé avec le jeton", async () => {
    const { impl, calls } = fakeFetch({
      [`${SERVER}/api/v2/assets/?`]: {
        next: null,
        results: [
          { uid: "aBc123", name: "Dépistage PB", asset_type: "survey", has_deployment: true, deployment__submission_count: 3 },
          { uid: "brouillon", name: "Brouillon", asset_type: "survey", has_deployment: false },
        ],
      },
      [`${SERVER}/api/v2/assets/aBc123/data/?format=json&start=0`]: {
        count: 3,
        next: `${SERVER}/api/v2/assets/aBc123/data/?start=2`,
        results: [{ _id: 1, pb_mm: "120" }, { _id: 2, pb_mm: "108" }],
      },
      [`${SERVER}/api/v2/assets/aBc123/data/?format=json&start=5000`]: { count: 3, next: null, results: [] },
    });
    const forms = await listForms("kobo", SERVER, { token: "secret" }, impl);
    assert.deepEqual(forms, [{ id: "aBc123", name: "Dépistage PB", submissions: 3 }]);
    assert.equal(calls[0].headers.Authorization, "Token secret");

    const limited = await fetchSubmissions("kobo", SERVER, { token: "secret" }, "aBc123", 2, impl);
    assert.equal(limited.body.length, 2);
    assert.equal(limited.total, 3);
    assert.equal(limited.truncated, true);
    await assert.rejects(fetchSubmissions("kobo", SERVER, { token: "secret" }, "../../x", 10, impl));
  });

  it("ODK : projets, formulaires et soumissions OData avec authentification", async () => {
    const { impl, calls } = fakeFetch({
      [`${SERVER}/v1/projects/7/forms/depistage.svc/Submissions`]: {
        "@odata.count": 1,
        value: [{ __id: "uuid:1", enfant: { pb_mm: 118 } }],
      },
      [`${SERVER}/v1/projects/7/forms`]: [{ xmlFormId: "depistage", name: "Dépistage", submissions: 1 }],
      [`${SERVER}/v1/projects`]: [{ id: 7, name: "Kasongo" }],
    });
    const forms = await listForms("odk", SERVER, { email: "a@b.org", password: "pw" }, impl);
    assert.deepEqual(forms, [{ id: "7:depistage", name: "Kasongo — Dépistage", submissions: 1 }]);
    assert.equal(calls[0].headers.Authorization, `Basic ${Buffer.from("a@b.org:pw").toString("base64")}`);
    const data = await fetchSubmissions("odk", SERVER, { email: "a@b.org", password: "pw" }, "7:depistage", 100, impl);
    assert.deepEqual(data.headers, ["instance_id", "pb_mm"]);
    assert.equal(data.truncated, false);
  });

  it("identifiants refusés → erreur « auth »", async () => {
    const { impl } = fakeFetch({ [`${SERVER}/api/v2/assets/`]: { detail: "Invalid token." } }, 401);
    await assert.rejects(listForms("kobo", SERVER, { token: "mauvais" }, impl), /auth/);
    await assert.rejects(listForms("kobo", SERVER, {}, impl), /auth/);
  });
});

describe("connecteurs Kobo / ODK : questions du formulaire", () => {
  const KOBO_CONTENT = {
    translations: ["English (en)", "Français (fr)"],
    survey: [
      { type: "start", name: "start" },
      { type: "begin_group", name: "enfant", label: ["Child", "Enfant"] },
      { type: "text", $autoname: "child_id", label: ["Child ID", "Identifiant"], required: true },
      { type: "integer", name: "age_mois", label: ["Age", "Âge (mois)"], required: true, constraint: ". >= 6 and . <= 59" },
      { type: "select_one", select_from_list_name: "sexe", name: "sexe", label: ["Sex", "Sexe"], required: true },
      { type: "decimal", name: "pb_mm", label: ["MUAC", "PB (mm)"], hint: ["in mm", "en mm"], relevant: "${age_mois} >= 6" },
      { type: "end_group" },
    ],
    choices: [
      { list_name: "sexe", name: "1", label: ["Boy", "Garçon"] },
      { list_name: "sexe", $autovalue: "2", label: ["Girl", "Fille"] },
    ],
  };

  it("Kobo : contenu JSON → XLSForm, libellés en français", () => {
    const sheets = koboContentToSheets(KOBO_CONTENT);
    const result = questionsFromSheets(sheets);
    assert.equal(result.source, "xlsform");
    assert.deepEqual(
      result.questions.map((q) => [q.name, q.type, q.label, q.required]),
      [
        ["child_id", "text", "Identifiant", true],
        ["age_mois", "integer", "Âge (mois)", true],
        ["sexe", "select_one", "Sexe", true],
        ["pb_mm", "decimal", "PB (mm)", false],
      ],
    );
    assert.deepEqual(result.questions[2].choices, [
      { value: "1", label: "Garçon" },
      { value: "2", label: "Fille" },
    ]);
    assert.equal(result.questions[3].hint, "en mm");
    assert.deepEqual(result.questions[3].relevant, [{ question: "age_mois", op: "gte", value: "6" }]);
  });

  it("Kobo : définition lue avec le jeton, identifiant contrôlé", async () => {
    const { impl, calls } = fakeFetch({ [`${SERVER}/api/v2/assets/aBc123/?format=json`]: { uid: "aBc123", content: KOBO_CONTENT } });
    const sheets = await fetchFormDefinition("kobo", SERVER, { token: "secret" }, "aBc123", impl);
    assert.equal(sheets[0].name, "survey");
    assert.equal(calls[0].headers.Authorization, "Token secret");
    await assert.rejects(fetchFormDefinition("kobo", SERVER, { token: "secret" }, "../x", impl), /bad_request/);
  });

  it("ODK : XLSForm déposé (.xlsx), sinon erreur claire", async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["type", "name", "label"], ["integer", "age", "Âge"]]), "survey");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["list_name", "name", "label"]]), "choices");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["form_title"], ["Dépistage"]]), "settings");
    const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const calls: string[] = [];
    const impl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === `${SERVER}/v1/projects/7/forms/depistage.xlsx`) return new Response(new Uint8Array(bytes), { status: 200 });
      return new Response("", { status: 404 });
    }) as typeof fetch;
    const sheets = await fetchFormDefinition("odk", SERVER, { email: "a@b.org", password: "pw" }, "7:depistage", impl);
    assert.deepEqual(
      sheets.map((sheet) => sheet.name),
      ["survey", "choices"],
    );
    assert.deepEqual(questionsFromSheets(sheets).questions.map((q) => q.name), ["age"]);
    await assert.rejects(fetchFormDefinition("odk", SERVER, { email: "a@b.org", password: "pw" }, "7:xml_seul", impl), /no_xlsform/);
    assert.ok(calls.includes(`${SERVER}/v1/projects/7/forms/xml_seul.xls`));
  });
});

describe("connecteurs : connexion protégée contre le changement d'adresse DNS", () => {
  async function localServer(): Promise<{ server: Server; port: number }> {
    const server = createServer((request, response) => {
      const body = gzipSync(JSON.stringify({ ok: true, path: request.url }));
      response.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip" });
      response.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { server, port: (server.address() as AddressInfo).port };
  }

  it("refuse un nom qui se résout en adresse interne au moment de la connexion", async () => {
    const { server, port } = await localServer();
    try {
      // « localhost » passe ici sans checkServer : c'est la résolution de la connexion
      // elle-même qui doit refuser 127.0.0.1.
      await assert.rejects(guardedFetch(false)(`https://localhost:${port}/`), /blocked_server/);
      await assert.rejects(guardedFetch(false)(`http://localhost:${port}/`), /blocked_server/);
      await assert.rejects(guardedFetch(false)(`https://127.0.0.1:${port}/`), /blocked_server/);
    } finally {
      server.close();
    }
  });

  it("joint un serveur autorisé et décompresse la réponse", async () => {
    const { server, port } = await localServer();
    try {
      const response = await guardedFetch(true)(`http://localhost:${port}/v1/projects`, { headers: { Accept: "application/json" } });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true, path: "/v1/projects" });
    } finally {
      server.close();
    }
  });
});
