/**
 * Corrections ligne à ligne : seconde condition et duplication (`expand` de Stata),
 * dans le moteur et dans les scripts R / Python exécutés.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import Papa from "papaparse";
import { generateScript, SCRIPT_DATA_FILE } from "@/lib/engine/codegen";
import { tableToCsvParts } from "@/lib/engine/parse";
import { tableFromRows } from "@/lib/engine/table";
import { applyPipeline } from "@/lib/engine/wrangle";
import type { CellPatch, CodebookVariable, DataRow } from "@/types";

const codebook: CodebookVariable[] = [
  { name: "id", label: "id", type: "id", role: "ID", missingValues: [] },
  { name: "date", label: "date", type: "text", role: "Other", missingValues: [] },
  { name: "visit", label: "visite", type: "numeric", role: "Other", missingValues: [] },
  { name: "poids", label: "poids", type: "numeric", role: "Outcome", missingValues: [] },
];
const values = [
  { id: "1071", date: "2021-11-26", visit: 5, poids: 7.7 },
  { id: "1071", date: "2021-10-22", visit: 1, poids: 6.5 },
  { id: "2021", date: "2021-10-11", visit: 2, poids: 8.1 },
  { id: "2021", date: "2021-10-18", visit: 3, poids: 8.4 },
];
const rows: DataRow[] = values.map((row, index) => ({ _id: index + 1, _anomalies: [], _flags: [], ...row }));
const columns = codebook.map((variable) => variable.name);

// Comme le do-file : la visite du 26/11 est dupliquée en 3, puis chaque copie reçoit sa date et sa visite.
const patches: CellPatch[] = [
  { id: "c1", matchVar: "id", matchValue: "1071", matchVar2: "copie", matchValue2: "1", setVar: "visit", setValue: "3" },
  { id: "c2", matchVar: "id", matchValue: "1071", matchVar2: "copie", matchValue2: "2", setVar: "visit", setValue: "4" },
  { id: "c3", matchVar: "id", matchValue: "1071", matchVar2: "visit", matchValue2: "3", setVar: "date", setValue: "2021-11-12" },
  { id: "e1", matchVar: "id", matchValue: "1071", matchVar2: "date", matchValue2: "2021-11-26", setVar: "copie", setValue: "", expand: 3 },
  { id: "c4", matchVar: "id", matchValue: "2021", matchVar2: "visit", matchValue2: "3", setVar: "poids", setValue: "8.5" },
];

const expected = applyPipeline(rows, codebook, [], [], patches);

describe("corrections : seconde condition et duplication (expand)", () => {
  it("moteur : 3 copies, numérotées, _id neufs, puis corrigées une à une", () => {
    assert.equal(expected.length, 6);
    const copies = expected.filter((row) => row.id === "1071" && row.copie !== undefined && row.copie !== null);
    assert.deepEqual(copies.map((row) => row.copie), [0, 1, 2]);
    assert.deepEqual(copies.map((row) => row.visit), [5, 3, 4]);
    assert.deepEqual(copies.map((row) => row.date), ["2021-11-26", "2021-11-12", "2021-11-26"]);
    assert.equal(new Set(expected.map((row) => row._id)).size, 6, "_id uniques");
    // Seconde condition : seule la visite 3 de l'enfant 2021 change.
    assert.deepEqual(expected.filter((row) => row.id === "2021").map((row) => row.poids), [8.1, 8.5]);
  });

  const dirs: string[] = [];
  after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const available = (command: string, args: string[]) => spawnSync(command, args, { encoding: "utf8" }).status === 0;

  function run(lang: "python" | "r") {
    const dir = mkdtempSync(path.join(tmpdir(), "dataclira-patch-"));
    dirs.push(dir);
    const csv = tableToCsvParts(tableFromRows(rows), Uint32Array.from(rows.keys()), columns).join("");
    writeFileSync(path.join(dir, SCRIPT_DATA_FILE), `﻿${csv}`);
    let script = generateScript([], codebook, lang, [], patches, { sourceColumns: columns, stamp: "2026-01-01" });
    if (lang === "r") script = script.replace("library(tidyverse)", "suppressMessages({library(dplyr); library(readr)})");
    const file = lang === "r" ? "clean.R" : "clean.py";
    writeFileSync(path.join(dir, file), script);
    const result = lang === "r"
      ? spawnSync("Rscript", ["--vanilla", file], { cwd: dir, encoding: "utf8" })
      : spawnSync("python3", ["-I", file], { cwd: dir, encoding: "utf8" });
    assert.equal(result.status, 0, `${lang} a échoué :\n${result.stderr}`);
    const out = Papa.parse<Record<string, string>>(readFileSync(path.join(dir, "data_cleaned.csv"), "utf8").replace(/^﻿/, ""), { header: true, skipEmptyLines: true }).data;
    const key = (row: Record<string, unknown>) => `${row.id}|${Number(row.visit)}|${row.date}|${Number(row.poids)}`;
    assert.deepEqual(out.map(key).sort(), expected.map(key).sort(), lang);
  }

  it("Python : même résultat que le moteur", { skip: !available("python3", ["-c", "import pandas"]) && "pandas absent" }, () => run("python"));
  it("R : même résultat que le moteur", { skip: !available("Rscript", ["-e", "library(dplyr)"]) && "dplyr absent" }, () => run("r"));

  it("Stata : expand puis numérotation des copies", () => {
    const script = generateScript([], codebook, "stata", [], patches, { sourceColumns: columns });
    assert.match(script, /expand 3 if copie_new/);
    assert.match(script, /replace visit = 3 if id == "?1071"? & copie == 1/);
    assert.ok(script.indexOf("expand 3") < script.indexOf("replace visit = 3"), "expand avant les corrections");
  });
});
