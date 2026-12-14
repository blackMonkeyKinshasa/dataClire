import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { columnNames, submissionsToMatrix } from "@/lib/connectors/records";
import { guardedFetch } from "@/lib/connectors/guarded-fetch";
import { checkServer, fetchSubmissions, isPrivateAddress, listForms } from "@/lib/connectors/server";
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
