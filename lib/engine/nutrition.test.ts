/**
 * Focus malnutrition infantile (6–59 mois, OMS 2006 / CMAM) : reconnaissance des
 * mesures, plages par défaut, codes manquants, statut MAS / MAM, projet démo,
 * moteurs appliqués à l'import et scripts générés (R / Python exécutés).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import Papa from "papaparse";
import { anthroKindFromName, classifyAcuteMalnutrition, detectAnthro } from "@/lib/engine/anthropometry";
import { generateScript, SCRIPT_DATA_FILE } from "@/lib/engine/codegen";
import { inferCodebook } from "@/lib/engine/infer";
import { matrixToTable, tableToCsvParts } from "@/lib/engine/parse";
import { materializeRow } from "@/lib/engine/result";
import { defaultReport, nutritionPrevalence } from "@/lib/engine/report-doc";
import { defaultRulesFromCodebook } from "@/lib/engine/wrangle";
import { computeWhoZscores } from "@/lib/engine/who-zscore";
import { createSampleProject } from "@/lib/sample-data";
import { applyAutoNutritionEngines } from "@/lib/store/app-store";
import type { DataRow, Project } from "@/types";

function rowsOf(columns: Record<string, Array<string | number | boolean | null>>): DataRow[] {
  const names = Object.keys(columns);
  const length = columns[names[0]].length;
  return Array.from({ length }, (_, index) => {
    const row: DataRow = { _id: index + 1, _anomalies: [], _flags: [] };
    for (const name of names) row[name] = columns[name][index];
    return row;
  });
}

describe("nutrition · reconnaissance des mesures", () => {
  it("noms usuels Kobo / ODK / SMART, accents et unités compris", () => {
    assert.equal(anthroKindFromName("périmètre_brachial_pb_mm"), "muac");
    assert.equal(anthroKindFromName("PB"), "muac");
    assert.equal(anthroKindFromName("muac_cm"), "muac");
    assert.equal(anthroKindFromName("Poids (kg)"), "weight");
    assert.equal(anthroKindFromName("taille_cm"), "height");
    assert.equal(anthroKindFromName("lenhei"), "height");
    assert.equal(anthroKindFromName("age_du_participant_en_mois"), "age");
    assert.equal(anthroKindFromName("Œdèmes bilatéraux"), "oedema");
    assert.equal(anthroKindFromName("sexe_enfant"), "sex");
    assert.equal(anthroKindFromName("whz"), "whz");
  });

  it("ignore les faux amis : taille du ménage, position de mesure, âge de la mère", () => {
    assert.equal(anthroKindFromName("taille_menage"), null);
    assert.equal(anthroKindFromName("a_quelle_position_la_taille_a_t_elle_été_mesurée"), null);
    assert.equal(anthroKindFromName("age_mere"), null);
    assert.equal(anthroKindFromName("village"), null);
  });

  it("unités et plages plausibles 6–59 mois", () => {
    assert.deepEqual(pickRange(detectAnthro("age_mois", [12, 24, 36])), ["months", 6, 59]);
    assert.deepEqual(pickRange(detectAnthro("age_jours", [400, 800])), ["days", 183, 1826]);
    assert.deepEqual(pickRange(detectAnthro("poids", [8.2, 10.1, 12.5])), ["kg", 3, 30]);
    assert.deepEqual(pickRange(detectAnthro("poids", [8200, 10100, 12500])), ["g", 3000, 30000]);
    assert.deepEqual(pickRange(detectAnthro("pb", [125, 140, 132])), ["mm", 70, 230]);
    assert.deepEqual(pickRange(detectAnthro("pb", [12.5, 14.0, 13.2])), ["cm", 7, 23]);
    // Âges d'adultes : la plage enfant ne s'applique pas.
    assert.deepEqual(pickRange(detectAnthro("age_years", [25, 33, 41, 52, 60])), ["years", undefined, undefined]);
  });
});

function pickRange(spec: ReturnType<typeof detectAnthro>) {
  return [spec?.unit, spec?.min, spec?.max];
}

describe("nutrition · dictionnaire et règles par défaut", () => {
  const rows = rowsOf({
    child_id: ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9", "E10"],
    age_mois: [12, 24, 99, 36, 48, 18, 30, 9, 15, 40],
    poids_kg: [8.1, 11.2, 13.4, 12.8, 15.1, 9.2, 8100, 7.4, 8.8, 12.9],
    taille_cm: [72, 85, 95, 92, 101, 77, 88, 99, 76, 95],
    pb_mm: [128, 142, 88, 99, 150, 121, 136, 999, 131, 147],
    oedemes: ["non", "non", "non", "oui", "non", "non", "non", "non", "non", "non"],
  });
  const codebook = inferCodebook(rows);
  const byName = Object.fromEntries(codebook.map((variable) => [variable.name, variable]));

  it("rôle Anthropométrie, libellés avec unités, plages plausibles", () => {
    assert.equal(byName.poids_kg.role, "Anthropometry");
    assert.equal(byName.pb_mm.role, "Anthropometry");
    assert.equal(byName.oedemes.role, "Anthropometry");
    assert.equal(byName.age_mois.role, "Demographic");
    assert.equal(byName.pb_mm.label, "PB / MUAC (mm)");
    assert.equal(byName.poids_kg.label, "Poids (kg)");
    assert.deepEqual([byName.age_mois.min, byName.age_mois.max], [6, 59]);
    assert.deepEqual([byName.poids_kg.min, byName.poids_kg.max], [3, 30]);
    assert.deepEqual([byName.taille_cm.min, byName.taille_cm.max], [45, 125]);
  });

  it("PB de 88 et 99 mm gardés (vrais enfants MAS), 999 codé manquant ; âge 99 mois codé manquant", () => {
    assert.deepEqual(byName.pb_mm.missingValues, [999]);
    assert.deepEqual(byName.age_mois.missingValues, [99]);
    // Une taille de 99 cm est plausible : jamais prise pour un code.
    assert.deepEqual(byName.taille_cm.missingValues, []);
  });

  it("règles de plage nommées avec l'unité et la population cible", () => {
    const names = defaultRulesFromCodebook(codebook).map((rule) => rule.name);
    assert.ok(names.includes("Âge hors population cible [6 ; 59] mois (age_mois)"), names.join("\n"));
    assert.ok(names.includes("Poids implausible [3 ; 30] kg (poids_kg)"));
    assert.ok(names.includes("PB / MUAC implausible [70 ; 230] mm (pb_mm)"));
  });
});

describe("nutrition · statut MAS / MAM (OMS, CMAM)", () => {
  const cases: Array<[Parameters<typeof classifyAcuteMalnutrition>[0], string | null]> = [
    [{ muac: 114 }, "MAS"],
    [{ muac: 115 }, "MAM"],
    [{ muac: 124 }, "MAM"],
    [{ muac: 125 }, "Normal"],
    [{ muac: 11.4, muacUnit: "cm" }, "MAS"],
    [{ whz: -3.01 }, "MAS"],
    [{ whz: -3 }, "MAM"],
    [{ whz: -2.01 }, "MAM"],
    [{ whz: -2 }, "Normal"],
    [{ muac: 140, oedema: true }, "MAS"],
    [{ muac: 140, oedema: "Oui" }, "MAS"],
    [{ muac: 140, oedema: "non" }, "Normal"],
    [{ muac: 130, whz: -3.5 }, "MAS"],
    // Mesures hors limites de plausibilité : ignorées.
    [{ muac: 999 }, null],
    [{ whz: -7.2 }, null],
    [{ muac: 999, whz: -1 }, "Normal"],
    [{}, null],
  ];
  for (const [input, wanted] of cases) {
    it(`${JSON.stringify(input)} → ${wanted}`, () => {
      assert.equal(classifyAcuteMalnutrition(input), wanted);
    });
  }
});

function statusById(project: Project) {
  const result: Record<string, unknown> = {};
  for (let index = 0; index < project.clean.table.rowCount; index += 1) {
    const row = materializeRow(project.clean, index);
    result[`${row.child_id}#${row._id}`] = row.statut_nutri;
  }
  return result;
}

describe("nutrition · projet démo et moteurs appliqués à l'import", () => {
  const project = createSampleProject();

  it("z-scores OMS et statut nutritionnel préparés, moteurs nutrition en tête", () => {
    assert.deepEqual(project.appliedEngines, ["program_outcomes", "who_zscore"]);
    assert.ok(project.codebook.some((variable) => variable.name === "whz"));
    const status = project.codebook.find((variable) => variable.name === "statut_nutri");
    assert.equal(status?.type, "categorical");
  });

  it("chaque enfant reçoit le statut attendu", () => {
    assert.deepEqual(statusById(project), {
      "ENF-001#1": "Normal",
      "ENF-002#2": "MAS", // PB 108 mm
      "ENF-003#3": "MAM", // PB 121 mm, WHZ −2,5
      "ENF-004#4": "MAS", // œdèmes
      "ENF-005#5": "MAS", // WHZ −3,45 avec PB 127 mm
      "ENF-006#6": "Normal",
      "ENF-007#7": "Normal", // âge 99 → manquant, PB normal
      "ENF-008#8": "Normal",
      "ENF-009#9": "Normal", // poids en grammes : WHZ aberrant ignoré
      "ENF-010#10": "Normal", // PB 999 → manquant, WHZ normal
      "ENF-011#11": "MAS", // PB 88 mm : vraie mesure
      "ENF-012#12": "Normal",
      "ENF-013#13": "Normal",
      "ENF-014#14": "MAM", // PB 124 mm
      "ENF-015#15": "Normal",
      "ENF-015#16": "Normal",
    });
  });

  it("erreurs de saisie typiques signalées", () => {
    const flags = (id: number) => materializeRow(project.clean, id - 1)._flags;
    assert.ok(flags(7).includes("missing:age_mois"));
    assert.ok(flags(8).includes("range:age_mois"));
    assert.ok(flags(9).includes("range:poids_kg"));
    assert.ok(flags(10).includes("missing:pb_mm"));
    assert.ok(!flags(11).some((flag) => flag.startsWith("missing:pb_mm") || flag.startsWith("range:pb_mm")));
    assert.ok(flags(12).includes("equals:consentement"));
    assert.ok(flags(13).includes("range:taille_cm"));
    assert.ok(flags(16).includes("duplicate"));
  });

  it("une seule règle de plage pour le PB (dictionnaire et moteur CMAM non dupliqués)", () => {
    const muacRanges = project.rules.filter((rule) => rule.kind === "range" && rule.targetVar === "pb_mm");
    assert.equal(muacRanges.length, 1);
  });

  it("rapport par défaut : prévalences MAS / MAM et statut par sexe", () => {
    const prevalence = nutritionPrevalence(project)!;
    assert.deepEqual(
      [prevalence.classified, prevalence.mas, prevalence.mam, prevalence.gamPct],
      [16, 4, 2, 37.5],
    );
    const report = defaultReport(project);
    assert.match(report.title, /Rapport nutritionnel/);
    assert.ok(report.blocks.some((block) => block.kind === "frequencies" && block.variable === "statut_nutri"));
    assert.ok(report.blocks.some((block) => block.kind === "crosstab" && block.variable2 === "sexe"));
    assert.match(report.blocks[1].body ?? "", /malnutrition aiguë sévère \(MAS, 25 %\)/);
  });

  it("import d'un jeu sans mesure anthropométrique : aucun moteur ajouté", () => {
    const plain = { ...project, codebook: project.codebook.map((variable) => ({ ...variable, role: "Other" as const })), rules: [], derived: [], appliedEngines: [] };
    assert.equal(applyAutoNutritionEngines(plain), plain);
  });

  it("le CSV livré correspond au projet démo", () => {
    const text = readFileSync(path.join(process.cwd(), "public/samples/depistage_nutrition.csv"), "utf8");
    const matrix = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data;
    const table = matrixToTable(matrix[0], matrix.slice(1));
    assert.deepEqual(table.names, project.raw.names);
    assert.equal(table.rowCount, project.raw.rowCount);
    for (const name of table.names) {
      for (let index = 0; index < table.rowCount; index += 1) {
        assert.equal(
          String(materializeRow({ ...project.clean, table }, index)[name]),
          String(materializeRow({ ...project.clean, table: project.raw }, index)[name]),
          `${name} ligne ${index + 1}`,
        );
      }
    }
  });
});

describe("nutrition · scripts générés pour le statut MAS / MAM", () => {
  const project = createSampleProject();
  const columns = project.raw.names;
  const options = { sourceColumns: columns, stamp: "2026-01-01" };
  // Le WHZ est calculé dans l'application, pas dans le script : référence PB + œdèmes.
  const reference = Array.from({ length: project.raw.rowCount }, (_, index) => {
    const row = materializeRow({ ...project.clean, table: project.raw }, index);
    const muac = row.pb_mm === 999 ? null : Number(row.pb_mm);
    return classifyAcuteMalnutrition({ muac, oedema: row.oedemes });
  });

  const dirs: string[] = [];
  after(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  function workdir() {
    const dir = mkdtempSync(path.join(tmpdir(), "dataclira-nutri-"));
    dirs.push(dir);
    const csv = tableToCsvParts(project.raw, Uint32Array.from({ length: project.raw.rowCount }, (_, i) => i), columns).join("");
    writeFileSync(path.join(dir, SCRIPT_DATA_FILE), `﻿${csv}`);
    return dir;
  }
  function readStatus(dir: string) {
    const text = readFileSync(path.join(dir, "data_cleaned.csv"), "utf8").replace(/^﻿/, "");
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true }).data;
    return parsed.map((row) => (row.statut_nutri === "" || row.statut_nutri === "NA" ? null : row.statut_nutri));
  }
  const available = (command: string, args: string[]) => spawnSync(command, args, { encoding: "utf8" }).status === 0;
  const HAS_PYTHON = available("python3", ["-c", "import pandas, numpy"]);
  const HAS_R = available("Rscript", ["-e", "suppressMessages({library(dplyr); library(readr)})"]);

  it("les z-scores absents du fichier ne sont pas référencés par les scripts", () => {
    for (const lang of ["r", "python", "stata", "spss"] as const) {
      const script = generateScript(project.rules, project.codebook, lang, project.derived, [], options);
      assert.match(script, /WHZ calculé dans/, lang);
      assert.doesNotMatch(script, /who_flag|whz_who/, lang);
    }
  });

  it("Stata et SPSS : seuils 115 / 125 mm et œdèmes", () => {
    const stata = generateScript(project.rules, project.codebook, "stata", project.derived, [], options);
    assert.match(stata, /gen str6 statut_nutri = ""/);
    assert.match(stata, /replace statut_nutri = "MAS" if .*pb_mm < 115.*oedemes/);
    const spss = generateScript(project.rules, project.codebook, "spss", project.derived, [], options);
    assert.match(spss, /STRING statut_nutri \(A6\)\./);
    assert.match(spss, /IF \(.*pb_mm < 125.*\) statut_nutri = 'MAM'\./);
  });

  it("Python : exécuté, statut identique au moteur", { skip: !HAS_PYTHON && "python3/pandas absent" }, () => {
    const dir = workdir();
    writeFileSync(path.join(dir, "clean.py"), generateScript(project.rules, project.codebook, "python", project.derived, [], options));
    const run = spawnSync("python3", ["-I", "clean.py"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readStatus(dir), reference);
  });

  it("R : exécuté, statut identique au moteur", { skip: !HAS_R && "Rscript/dplyr/readr absent" }, () => {
    const dir = workdir();
    const script = generateScript(project.rules, project.codebook, "r", project.derived, [], options).replace(
      "library(tidyverse)",
      "suppressMessages({library(dplyr); library(readr)})",
    );
    writeFileSync(path.join(dir, "clean.R"), script);
    const run = spawnSync("Rscript", ["--vanilla", "clean.R"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readStatus(dir), reference);
  });
});

describe("z-score poids-taille (WHZ) : position de mesure, comme l'OMS et zscore06", () => {
  const whz = (ageMonths: number, height: number, measure: "H" | "L", weight = 11) =>
    computeWhoZscores({ sex: 1, age: ageMonths, ageUnit: "months", weight, height, measure }).whz;

  it("≥ 24 mois mesuré couché : taille = longueur − 0,7 cm (table poids-taille)", () => {
    assert.equal(whz(30, 85, "L"), whz(30, 84.3, "H"));
    assert.notEqual(whz(30, 85, "L"), whz(30, 85, "H"));
  });

  it("< 24 mois mesuré debout : longueur = taille + 0,7 cm (table poids-longueur)", () => {
    assert.equal(whz(18, 75, "H", 9), whz(18, 75.7, "L", 9));
  });

  it("hors table après correction : pas de z-score (pas de bascule sur l'autre table)", () => {
    // 27 mois, 65,0 cm couché → 64,3 cm : sous la table poids-taille (65–120 cm).
    assert.equal(whz(27, 65, "L", 6.1), null);
    assert.notEqual(whz(27, 65.7, "L", 6.1), null);
  });

  it("après 60 mois : WHZ jusqu'à 1856 jours (OMS anthro), HAZ / WAZ / PB-âge vides", () => {
    const at = (days: number) => computeWhoZscores({ sex: 2, age: days, ageUnit: "days", weight: 16, height: 105, muac: 150, measure: "H" });
    const z1840 = at(1840);
    assert.notEqual(z1840.whz, null);
    assert.equal(z1840.haz, null);
    assert.equal(z1840.waz, null);
    assert.equal(z1840.acaz, null);
    assert.equal(at(1840).whz, at(1000).whz);
    assert.equal(at(1857).whz, null);
    assert.notEqual(at(1826).haz, null);
  });

  it("méthode zscore06 : HAZ / WAZ / IMC jusqu'à 61 mois (tables prolongées), identique avant 60 mois", () => {
    const base = { sex: 1, ageUnit: "days" as const, weight: 14.2, height: 98.5, muac: 150, measure: "H" };
    const who = (age: number) => computeWhoZscores({ ...base, age });
    const z06 = (age: number) => computeWhoZscores({ ...base, age, method: "zscore06" });
    for (const age of [200, 900, 1826]) assert.deepEqual(z06(age), who(age));
    const late = z06(1845);
    assert.equal(who(1845).haz, null);
    assert.notEqual(late.haz, null);
    assert.notEqual(late.waz, null);
    assert.notEqual(late.bmiz, null);
    assert.equal(late.acaz, null);
    // La courbe continue : à taille égale, un enfant plus âgé a un HAZ plus bas.
    assert.ok(late.haz! < z06(1826).haz!);
    assert.equal(z06(1857).haz, null);
    assert.equal(z06(1857).whz, null);
  });
});
