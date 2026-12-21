import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coverageOf, coverageTotals, exportTable, parseZonesCsv, toCoverage, toCsv } from "./census";
import type { Submission } from "./types";

describe("parseZonesCsv", () => {
  it("lit les niveaux, les noms, les attendus et la position", () => {
    const parsed = parseZonesCsv(
      "\uFEFFprovince_code;province;commune_code;commune;zd_code;Ménages;lat;lng\nKN;Kinshasa;LIM;Limete;01;120;-4,35;15.34\nKN;Kinshasa;LIM;Limete;02;80;;\n",
    );
    assert.deepEqual(parsed.levels, ["Province", "Commune", "Zd"]);
    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(parsed.rows[0], { codes: ["KN", "LIM", "01"], names: ["Kinshasa", "Limete", "01"], expected: 120, lat: -4.35, lng: 15.34 });
    assert.deepEqual(parsed.rows[1], { codes: ["KN", "LIM", "02"], names: ["Kinshasa", "Limete", "02"], expected: 80 });
  });

  it("signale codes invalides, doublons et en-tête sans niveau", () => {
    const parsed = parseZonesCsv('province_code,province\nKN,"Kinshasa, ville"\nK N,x\nKN,Kinshasa\n');
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].names[0], "Kinshasa, ville");
    assert.equal(parsed.errors.length, 2);
    assert.match(parseZonesCsv("nom;menages\nx;1").errors[0], /niveau_code/);
  });

  it("accepte une ligne de niveau supérieur seul (province sans commune)", () => {
    const parsed = parseZonesCsv("province_code;commune_code\nKN;\nKN;LIM\n");
    assert.deepEqual(parsed.rows.map((row) => row.codes), [["KN"], ["KN", "LIM"]]);
  });
});

describe("couverture", () => {
  it("couleur selon le taux", () => {
    assert.deepEqual(coverageOf({ received: 3 }), { tone: "none" });
    assert.equal(coverageOf({ expected: 100, received: 96 }).tone, "emerald");
    assert.equal(coverageOf({ expected: 100, received: 60 }).tone, "amber");
    assert.equal(coverageOf({ expected: 100, received: 20 }).tone, "rose");
    assert.equal(coverageOf({ expected: 100, received: 130 }).tone, "amber");
  });

  it("toCoverage et totaux", () => {
    const coverage = toCoverage({
      levels: ["Province"],
      parent: null,
      items: [
        { id: "a", code: "HK", name: "Haut-Katanga", level: 1, path: "HK", children: 1, expected: 200, received: 1, review: 0, last_received_at: null, lat: null, lng: null },
        { id: "b", code: "KN", name: "Kinshasa", level: 1, path: "KN", children: 2, expected: null, received: 5, review: 2, last_received_at: "2026-12-14T10:00:00Z", lat: -4.3, lng: 15.3 },
      ],
      total: 7,
      unzoned: 1,
    });
    assert.equal(coverage.items[1].expected, undefined);
    assert.deepEqual(coverage.items[1].lat, -4.3);
    assert.deepEqual(coverageTotals(coverage.items), { expected: 200, received: 6, review: 2 });
  });
});

describe("export par zone", () => {
  it("colonnes de niveaux, GPS en deux colonnes, CSV échappé", () => {
    const submission: Submission = {
      id: "s1",
      surveyId: "v",
      version: 1,
      enumeratorId: "a1",
      answers: { chef: 'Mbala; dit "Papa"', gps: { lat: -4.35, lng: 15.34 }, _zone: "z" },
      startedAt: "",
      completedAt: "",
      receivedAt: "2026-12-14T10:00:00Z",
      checksum: "x",
      status: "review",
      zonePath: "KN/LIM/01",
    };
    const table = exportTable([submission], {
      levels: ["Province", "Commune", "Zone de dénombrement"],
      questions: [
        { name: "chef", type: "text" },
        { name: "gps", type: "geopoint" },
      ],
      enumerators: { a1: "Ali" },
    });
    assert.deepEqual(table.columns, ["province", "commune", "zone_de_denombrement", "zone", "fiche", "enqueteur", "recue_le", "etat", "chef", "gps_lat", "gps_lng"]);
    assert.deepEqual(table.rows[0], ["KN", "LIM", "01", "KN/LIM/01", "s1", "Ali", "2026-12-14T10:00:00Z", "a_verifier", 'Mbala; dit "Papa"', "-4.35", "15.34"]);
    assert.match(toCsv(table), /"Mbala; dit ""Papa"""/);
  });
});
