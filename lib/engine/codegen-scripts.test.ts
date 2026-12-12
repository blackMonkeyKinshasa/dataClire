/**
 * Scripts générés face à des noms et valeurs « sales » (terrain réel) :
 * accents, espaces, mots réservés, noms longs, guillemets, tentatives d'injection.
 *
 * Les scripts Python et R sont exécutés pour de vrai quand `python3` (pandas)
 * et `Rscript` (dplyr, readr) sont disponibles, et leurs résultats comparés
 * ligne à ligne au moteur de l'application. Stata et SPSS : contrôles statiques.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import Papa from "papaparse";
import { generateScript, SCRIPT_DATA_FILE } from "@/lib/engine/codegen";
import { tableToCsvParts } from "@/lib/engine/parse";
import { tableFromRows } from "@/lib/engine/table";
import { applyPipeline } from "@/lib/engine/wrangle";
import type { CleaningRule, CodebookVariable, DataRow } from "@/types";

const ID = "ID participant";
const AGE = "Âge (années)";
const WEIGHT = "poids kg";
const RESERVED = "if";
const WEIRD = 'nom "bizarre" `x` $HOME';
const FEVER = "pendant combien de jours l'enfant a-t-il fait la fièvre";
const COUGH = "pendant combien de jours l'enfant a-t-il eu la toux";
const CONSENT = "consentement";

const PY_PAYLOAD = "N/A'); open('PWNED_PY','w').write('x') #";
const R_PAYLOAD = 'x"); file.create("PWNED_R"); ("';

const codebook: CodebookVariable[] = [
  { name: ID, label: "Identifiant", type: "id", role: "ID", missingValues: [] },
  { name: AGE, label: "Âge \"révolu\"", type: "numeric", role: "Demographic", missingValues: [-99] },
  { name: WEIGHT, label: "Poids", type: "numeric", role: "Other", missingValues: [] },
  { name: RESERVED, label: "Score", type: "numeric", role: "Outcome", missingValues: [] },
  { name: WEIRD, label: "Texte libre", type: "categorical", role: "Other", missingValues: [PY_PAYLOAD] },
  { name: FEVER, label: "Jours de fièvre", type: "numeric", role: "Other", missingValues: [999] },
  { name: COUGH, label: "Jours de toux", type: "numeric", role: "Other", missingValues: [] },
  { name: CONSENT, label: "Consentement", type: "binary", role: "Ethics", missingValues: [] },
];

function rule(id: string, partial: Omit<CleaningRule, "id" | "name" | "active">): CleaningRule {
  // Le nom de règle contient un saut de ligne : il ne doit jamais sortir du commentaire.
  return { id, name: `Règle ${id}\nprint("sortie du commentaire")`, active: true, ...partial };
}

const rules: CleaningRule[] = [
  rule("sentinel-age", { kind: "sentinel", targetVar: AGE, action: "recode_missing", params: { values: [999] } }),
  rule("range-age", { kind: "range", targetVar: AGE, action: "flag", params: { min: 0, max: 120 } }),
  rule("consent", { kind: "consent", targetVar: CONSENT, action: "flag", params: { equals: 0 } }),
  rule("dup", { kind: "duplicate", targetVar: ID, action: "flag", params: { columns: [ID] } }),
  rule("required", { kind: "required", targetVar: WEIGHT, action: "flag", params: {} }),
  rule("iqr", { kind: "outlier_iqr", targetVar: WEIGHT, action: "flag", params: { k: 1.5 } }),
  rule("weird", { kind: "sentinel", targetVar: WEIRD, action: "recode_missing", params: { values: [R_PAYLOAD] } }),
];

type Values = Record<string, string | number | null>;
const data: Values[] = [
  { [ID]: "P01", [AGE]: 34, [WEIGHT]: 8.1, [RESERVED]: 3, [WEIRD]: "A", [FEVER]: 2, [COUGH]: 1, [CONSENT]: 1 },
  { [ID]: "P02", [AGE]: -99, [WEIGHT]: 7.5, [RESERVED]: 4, [WEIRD]: PY_PAYLOAD, [FEVER]: 999, [COUGH]: null, [CONSENT]: 1 },
  { [ID]: "P03", [AGE]: 150, [WEIGHT]: 9800, [RESERVED]: 2, [WEIRD]: R_PAYLOAD, [FEVER]: 3, [COUGH]: 2, [CONSENT]: 1 },
  { [ID]: "P04", [AGE]: 28, [WEIGHT]: null, [RESERVED]: 5, [WEIRD]: "B, avec virgule", [FEVER]: null, [COUGH]: 4, [CONSENT]: 0 },
  { [ID]: "P05", [AGE]: 999, [WEIGHT]: 6.9, [RESERVED]: 1, [WEIRD]: "C", [FEVER]: 1, [COUGH]: null, [CONSENT]: 1 },
  { [ID]: "P05", [AGE]: 45, [WEIGHT]: 7.2, [RESERVED]: 2, [WEIRD]: "C", [FEVER]: 5, [COUGH]: 3, [CONSENT]: 1 },
  { [ID]: "P07", [AGE]: 52, [WEIGHT]: 8.4, [RESERVED]: 3, [WEIRD]: "D", [FEVER]: 2, [COUGH]: 2, [CONSENT]: 1 },
  { [ID]: "P08", [AGE]: 19, [WEIGHT]: 7.9, [RESERVED]: 4, [WEIRD]: "A", [FEVER]: 4, [COUGH]: 1, [CONSENT]: 1 },
];
const rawRows: DataRow[] = data.map((values, index) => ({ _id: index + 1, _anomalies: [], _flags: [], ...values }));
const columns = codebook.map((variable) => variable.name);
const expected = applyPipeline(rawRows, codebook, rules);

/** Colonnes générées par les scripts ↔ marqueurs posés par le moteur. */
const FLAG_COLUMNS: Array<[string, (row: DataRow) => boolean]> = [
  [`${AGE}_outlier`, (row) => row._flags.includes(`range:${AGE}`)],
  [`${CONSENT}_flag`, (row) => row._flags.includes(`equals:${CONSENT}`)],
  [`${ID}_dup_flag`, (row) => row._flags.includes("duplicate")],
  [`${WEIGHT}_missing`, (row) => row._flags.includes(`required:${WEIGHT}`)],
  [`${WEIGHT}_iqr_flag`, (row) => row._flags.includes(`outlier:${WEIGHT}`)],
];
const VALUE_COLUMNS = [AGE, FEVER, WEIRD, WEIGHT];

const workdirs: string[] = [];
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function workdir() {
  const dir = mkdtempSync(path.join(tmpdir(), "dataclira-scripts-"));
  workdirs.push(dir);
  // Même contenu que le bouton « data_raw.csv » (BOM UTF-8 compris).
  const csv = tableToCsvParts(tableFromRows(rawRows), Uint32Array.from(rawRows.keys()), columns).join("");
  writeFileSync(path.join(dir, SCRIPT_DATA_FILE), `﻿${csv}`);
  return dir;
}

function available(command: string, args: string[]) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  return result.status === 0;
}

const HAS_PYTHON = available("python3", ["-c", "import pandas, numpy"]);
const HAS_R = available("Rscript", ["-e", "suppressMessages({library(dplyr); library(readr)})"]);

function isMissing(value: string | undefined) {
  return value === undefined || value === "" || value === "NA";
}

function sameNumber(actual: string, wanted: unknown) {
  if (wanted === null || wanted === undefined) return isMissing(actual);
  if (typeof wanted === "number") return Math.abs(Number(actual) - wanted) < 1e-9;
  return actual === String(wanted);
}

function assertParity(dir: string, lang: string) {
  const text = readFileSync(path.join(dir, "data_cleaned.csv"), "utf8").replace(/^﻿/, "");
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  assert.equal(parsed.data.length, expected.length, `${lang} : nombre de lignes`);
  parsed.data.forEach((row, index) => {
    const engine = expected[index];
    for (const name of VALUE_COLUMNS) {
      assert.ok(
        sameNumber(row[name], engine[name]),
        `${lang} ligne ${index + 1}, « ${name} » : script=${row[name]} moteur=${engine[name]}`,
      );
    }
    for (const [column, test] of FLAG_COLUMNS) {
      assert.ok(column in row, `${lang} : colonne « ${column} » absente`);
      assert.equal(row[column], test(engine) ? "1" : "0", `${lang} ligne ${index + 1}, « ${column} »`);
    }
  });
  assert.ok(!existsSync(path.join(dir, "PWNED_PY")), `${lang} : injection Python exécutée`);
  assert.ok(!existsSync(path.join(dir, "PWNED_R")), `${lang} : injection R exécutée`);
}

describe("scripts générés · noms et valeurs sales", () => {
  it("le moteur traite le jeu comme attendu (référence)", () => {
    assert.equal(expected[1][AGE], null); // -99 (dictionnaire)
    assert.equal(expected[4][AGE], null); // 999 (règle)
    assert.equal(expected[1][FEVER], null); // 999 (dictionnaire)
    assert.equal(expected[1][WEIRD], null); // charge Python = sentinelle
    assert.equal(expected[2][WEIRD], null); // charge R = sentinelle
    assert.ok(expected[2]._flags.includes(`range:${AGE}`));
    assert.ok(expected[2]._flags.includes(`outlier:${WEIGHT}`));
    assert.ok(expected[5]._flags.includes("duplicate"));
  });

  it("Python : exécuté, résultat identique au moteur, aucune injection", { skip: !HAS_PYTHON && "python3/pandas absent" }, () => {
    const dir = workdir();
    const script = generateScript(rules, codebook, "python", [], [], { sourceColumns: columns, stamp: "2026-01-01" });
    writeFileSync(path.join(dir, "clean.py"), script);
    const run = spawnSync("python3", ["-I", "clean.py"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, `python3 a échoué :\n${run.stderr}`);
    assert.ok(!run.stdout.includes("sortie du commentaire"));
    assertParity(dir, "Python");
  });

  it("R : exécuté, résultat identique au moteur, aucune injection", { skip: !HAS_R && "Rscript/dplyr/readr absent" }, () => {
    const dir = workdir();
    const script = generateScript(rules, codebook, "r", [], [], { sourceColumns: columns, stamp: "2026-01-01" });
    assert.ok(!script.includes("clean_names"), "plus de clean_names() : les noms restent ceux de l'application");
    // tidyverse (méta-paquet) remplacé par ses composants utilisés.
    const runnable = script.replace(
      "library(tidyverse)",
      "suppressMessages({library(dplyr); library(readr)})",
    );
    writeFileSync(path.join(dir, "clean.R"), runnable);
    const run = spawnSync("Rscript", ["--vanilla", "clean.R"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, `Rscript a échoué :\n${run.stderr}`);
    assert.ok(!run.stdout.includes("sortie du commentaire"));
    assertParity(dir, "R");
  });

  it("R : les étapes sont chaînées par %>%", () => {
    const script = generateScript(rules, codebook, "r", [], [], { sourceColumns: columns });
    const chain = script.slice(script.indexOf("clean_data <- raw_data"), script.indexOf("var_labels"));
    const steps = chain.split("\n").filter((line) => /^\s+(mutate|filter|distinct)\(/.test(line));
    assert.ok(steps.length >= rules.length);
    // Chaque étape, sauf la dernière, se termine par un pipe.
    const pipes = (chain.match(/%>%/g) ?? []).length;
    assert.ok(pipes >= steps.length, `pipes=${pipes} étapes=${steps.length}`);
  });

  it("Stata : identifiants valides, uniques, ≤ 32 caractères, libellés conservés", () => {
    const script = generateScript(rules, codebook, "stata", [], [], { sourceColumns: columns });
    const renames = [...script.matchAll(/^rename v(\d+) (\S+)$/gm)];
    assert.equal(renames.length, columns.length);
    const ids = renames.map((match) => match[2]);
    for (const id of ids) assert.match(id, /^[A-Za-z_][A-Za-z0-9_]{0,31}$/);
    assert.equal(new Set(ids.map((id) => id.toLowerCase())).size, ids.length, "identifiants uniques");
    assert.ok(!ids.includes("if"), "mot réservé renommé");
    assert.match(script, /assert c\(k\) == 8/);
    // Variables générées aussi valides (gen / egen).
    for (const match of script.matchAll(/^(?:gen|egen)(?: long)? (\S+) =/gm)) {
      assert.match(match[1], /^[A-Za-z_][A-Za-z0-9_]{0,31}$/, match[1]);
    }
    // Le libellé avec guillemets passe par char(34), le `$` n'est pas une macro.
    assert.match(script, /"Âge " \+ char\(34\) \+ "révolu" \+ char\(34\) \+ ""/);
    assert.ok(!/[^\\]\$HOME/.test(script), "$HOME échappé");
    // Sentinelle numérique sur variable numérique, texte sur variable texte.
    assert.match(script, /replace [A-Za-z_0-9]+ = \. if inlist\([A-Za-z_0-9]+, -99\)/);
    assert.match(script, /replace [A-Za-z_0-9]+ = "" if inlist\(/);
    // Aucun saut de ligne de nom de règle hors commentaire.
    assert.ok(!/^print\(/m.test(script));
  });

  it("SPSS : GET DATA complet, identifiants valides, commentaires terminés par un point", () => {
    const script = generateScript(rules, codebook, "spss", [], [], { sourceColumns: columns });
    assert.ok(!script.includes("/VARIABLES=."), "liste de variables présente");
    const block = script.slice(script.indexOf("/VARIABLES="), script.indexOf("VARIABLE LABELS"));
    const vars = [...block.matchAll(/^\s+(\S+) (F12\.4|A255)\.?$/gm)].map((match) => match[1]);
    assert.equal(vars.length, columns.length);
    for (const id of vars) assert.match(id, /^[A-Za-z][A-Za-z0-9_]{0,63}$/);
    for (const line of script.split("\n").filter((item) => item.startsWith("*"))) {
      assert.ok(line.endsWith("."), `commentaire SPSS non terminé : ${line}`);
    }
    // Doublons : signalés (comme dans l'application), pas supprimés.
    assert.match(script, /COMPUTE \S+_dup_flag = 1 - \S+\./);
    assert.ok(!/SELECT IF \S+_first\./.test(script));
  });

  it("valeurs non numériques dans des paramètres numériques → manquant, jamais du code", () => {
    const evil = rule("evil", {
      kind: "range",
      targetVar: AGE,
      action: "flag",
      params: { min: "0); system('rm -rf ~'", max: 120 },
    });
    for (const lang of ["r", "python", "stata", "spss"] as const) {
      const script = generateScript([evil], codebook, lang, [], [], { sourceColumns: columns });
      assert.ok(!script.includes("rm -rf"), `${lang} : paramètre injecté`);
    }
  });
});
