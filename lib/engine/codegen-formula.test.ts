/**
 * Formules libres dans les scripts générés : R et Python exécutés pour de vrai
 * (quand Rscript / pandas sont là) et comparés ligne à ligne au moteur.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import Papa from "papaparse";
import { generateScript, SCRIPT_DATA_FILE } from "@/lib/engine/codegen";
import { codebookForDerived } from "@/lib/engine/panel";
import { tableToCsvParts } from "@/lib/engine/parse";
import { tableFromRows } from "@/lib/engine/table";
import { applyPipeline } from "@/lib/engine/wrangle";
import type { CodebookVariable, DataRow, DerivedVariable } from "@/types";

const base: CodebookVariable[] = [
  { name: "child", label: "Enfant", type: "id", role: "ID", missingValues: [] },
  { name: "visit", label: "Visite", type: "numeric", role: "Other", missingValues: [] },
  { name: "date visite", label: "Date", type: "date", role: "Other", missingValues: [] },
  { name: "poids", label: "Poids", type: "numeric", role: "Outcome", missingValues: [] },
  { name: "pb", label: "PB", type: "numeric", role: "Outcome", missingValues: [] },
  { name: "oed", label: "Œdèmes", type: "categorical", role: "Outcome", missingValues: [], categories: ["oui", "non"] },
];

const values: Array<Record<string, string | number | null>> = [
  { child: "A", visit: 2, "date visite": "2024-01-08", poids: 7.2, pb: 112, oed: "non" },
  { child: "A", visit: 1, "date visite": "2024-01-01", poids: 7.0, pb: 110, oed: "oui" },
  { child: "B", visit: 1, "date visite": "2024-02-01", poids: 9.0, pb: 121, oed: null },
  { child: "A", visit: 3, "date visite": "2024-01-15", poids: null, pb: 118, oed: "non" },
  { child: "B", visit: 2, "date visite": "2024-02-15", poids: 9.5, pb: 128, oed: "non" },
  { child: "C", visit: 1, "date visite": "2024-03-03", poids: 8.4, pb: null, oed: "non" },
];
const rawRows: DataRow[] = values.map((row, index) => ({ _id: index + 1, _anomalies: [], _flags: [], ...row }));

const panel = { idVar: "child", orderVar: "visit" };
const FORMULAS: Array<[string, string, boolean]> = [
  ["gain", "(poids - lag(poids)) * 1000", true],
  ["statut", 'if(pb < 115 or oed == "oui", "MAS", "autre")', false],
  ["duree", "last(`date visite`) - first(`date visite`)", true],
  ["depuis", '`date visite` - todate("2024-01-01")', false],
  ["nb", "group_count()", true],
  ["pmax", "group_max(poids)", true],
  ["arrondi", "round(poids / 3, 2)", false],
  ["manque", "missing(poids)", false],
  ["mix", "coalesce(poids, 0) + min(pb, 120)", false],
  ["rang", "rank()", true],
  ["pb_suiv", "lead(pb)", true],
  ["les_deux", "poids > 8 and pb > 120", false],
  ["etiquette", '"enf_" + child', false],
  ["gain_pos", "gain > 0", false],
  ["oed_maj", "upper(oed)", false],
  ["etiq_min", 'lower(trim("  ENF " + child))', false],
];
const derived: DerivedVariable[] = FORMULAS.map(([name, expression, grouped]) => ({
  id: name,
  name,
  label: name,
  kind: "formula",
  sourceVar: "",
  expression,
  resultType: ["statut", "etiquette", "oed_maj", "etiq_min"].includes(name) ? "text" : "numeric",
  ...(grouped ? panel : {}),
}));
const codebook = codebookForDerived(base, derived);
const columns = base.map((variable) => variable.name);
const expected = applyPipeline(rawRows, base, [], derived);

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function workdir() {
  const dir = mkdtempSync(path.join(tmpdir(), "dataclira-formula-"));
  dirs.push(dir);
  const csv = tableToCsvParts(tableFromRows(rawRows), Uint32Array.from(rawRows.keys()), columns).join("");
  writeFileSync(path.join(dir, SCRIPT_DATA_FILE), `﻿${csv}`);
  return dir;
}

const available = (command: string, args: string[]) => spawnSync(command, args, { encoding: "utf8" }).status === 0;
const HAS_PYTHON = available("python3", ["-c", "import pandas, numpy"]);
const HAS_R = available("Rscript", ["-e", "suppressMessages({library(dplyr); library(readr)})"]);

function same(actual: string | undefined, wanted: unknown) {
  if (wanted === null || wanted === undefined) return actual === undefined || actual === "" || actual === "NA";
  if (typeof wanted === "number") return Math.abs(Number(actual) - wanted) < 1e-6;
  return actual === String(wanted);
}

function assertParity(dir: string, lang: string) {
  const text = readFileSync(path.join(dir, "data_cleaned.csv"), "utf8").replace(/^﻿/, "");
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  assert.equal(parsed.data.length, expected.length, `${lang} : nombre de lignes`);
  for (const engine of expected) {
    // Les scripts trient par enfant et visite : on retrouve la ligne par sa clé.
    const row = parsed.data.find((item) => item.child === engine.child && Number(item.visit) === engine.visit);
    assert.ok(row, `${lang} : ligne ${engine.child}/${engine.visit} absente`);
    for (const [name] of FORMULAS) {
      assert.ok(same(row[name], engine[name]), `${lang} ${engine.child}/${engine.visit} « ${name} » : script=${row[name]} moteur=${engine[name]}`);
    }
  }
}

describe("formules libres · scripts générés", () => {
  it("moteur : valeurs de référence", () => {
    const a1 = expected.find((row) => row.child === "A" && row.visit === 2)!;
    assert.equal(a1.gain, 200);
    assert.equal(a1.duree, 14);
    assert.equal(a1.depuis, 7);
    assert.equal(a1.statut, "MAS");
    assert.equal(a1.etiquette, "enf_A");
  });

  it("Python : exécuté, identique au moteur", { skip: !HAS_PYTHON && "python3/pandas absent" }, () => {
    const dir = workdir();
    const script = generateScript([], codebook, "python", derived, [], { sourceColumns: columns, stamp: "2026-01-01" });
    assert.equal(script.match(/def _f_cmp/g)?.length, 1, "fonctions partagées émises une fois");
    writeFileSync(path.join(dir, "clean.py"), script);
    const run = spawnSync("python3", ["-I", "clean.py"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, `python3 a échoué :\n${run.stderr}`);
    assertParity(dir, "Python");
  });

  it("R : exécuté, identique au moteur", { skip: !HAS_R && "Rscript/dplyr absent" }, () => {
    const dir = workdir();
    const script = generateScript([], codebook, "r", derived, [], { sourceColumns: columns, stamp: "2026-01-01" }).replace(
      "library(tidyverse)",
      "suppressMessages({library(dplyr); library(readr)})",
    );
    writeFileSync(path.join(dir, "clean.R"), script);
    const run = spawnSync("Rscript", ["--vanilla", "clean.R"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, `Rscript a échoué :\n${run.stderr}`);
    assertParity(dir, "R");
  });

  it("Stata : by-groupes, egen et variables temporaires supprimées", () => {
    const script = generateScript([], codebook, "stata", derived, [], { sourceColumns: columns });
    assert.match(script, /sort child visit, stable/);
    assert.match(script, /by child: gen gain_g1 = gain_a1\[_n-1\]/);
    assert.match(script, /egen pmax_g1 = max\(pmax_a1\), by\(child\)/);
    assert.match(script, /by child: gen pb_suiv_g1 = pb_suiv_a1\[_n\+1\]/);
    assert.match(script, /gen str244 statut = cond\(/);
    assert.match(script, /date\(substr\(date_visite, 1, 10\), "YMD"\)/);
    assert.match(script, /drop gain_g1 gain_a1/);
    for (const match of script.matchAll(/^(?:by \S+: )?(?:gen|egen)(?: double| str244)? (\S+) =/gm)) {
      assert.match(match[1], /^[A-Za-z_][A-Za-z0-9_]{0,31}$/, match[1]);
    }
  });

  it("SPSS : formules simples traduites, les autres décrites en commentaire", () => {
    const script = generateScript([], codebook, "spss", derived, [], { sourceColumns: columns });
    assert.match(script, /COMPUTE manque = MISSING\(poids\)\./);
    assert.match(script, /\* gain = \(poids - lag\(poids\)\) \* 1000\./);
  });

  it("colonne calculée hors fichier : signalée", () => {
    const item: DerivedVariable = { id: "z", name: "mas_whz", label: "", kind: "formula", sourceVar: "", expression: "whz < -3" };
    const script = generateScript([], codebook, "r", [item], [], { sourceColumns: columns });
    assert.match(script, /absentes du fichier : whz|missing from the file: whz/);
  });
});
