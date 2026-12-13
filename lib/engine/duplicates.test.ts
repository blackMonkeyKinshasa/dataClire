/**
 * Doublons : un identifiant vide n'est jamais un doublon (ni signalé, ni supprimé),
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
import type { CleaningRule, CodebookVariable, DataRow } from "@/types";

const codebook: CodebookVariable[] = [
  { name: "child_id", label: "Enfant", type: "id", role: "ID", missingValues: [] },
  { name: "pb_mm", label: "PB", type: "numeric", role: "Anthropometry", missingValues: [] },
];
const values = [
  { child_id: "ENF-1", pb_mm: 120 },
  { child_id: null, pb_mm: 131 },
  { child_id: "ENF-1", pb_mm: 120 },
  { child_id: null, pb_mm: 129 },
  { child_id: "ENF-2", pb_mm: 140 },
  { child_id: null, pb_mm: 133 },
];
const rows: DataRow[] = values.map((row, index) => ({ _id: index + 1, _anomalies: [], _flags: [], ...row }));
const columns = codebook.map((variable) => variable.name);
const rule = (action: CleaningRule["action"]): CleaningRule => ({
  id: "dup",
  name: "Doublon",
  kind: "duplicate",
  targetVar: "child_id",
  action,
  params: { columns: ["child_id"] },
  active: true,
});

describe("doublons : identifiant vide", () => {
  it("moteur : seul le vrai doublon est supprimé, les 3 identifiants vides restent", () => {
    const kept = applyPipeline(rows, codebook, [rule("dedupe")], [], []);
    assert.deepEqual(kept.map((row) => row._id), [1, 2, 4, 5, 6]);
    const flagged = applyPipeline(rows, codebook, [rule("flag")], [], []);
    assert.deepEqual(flagged.filter((row) => row._flags.includes("duplicate")).map((row) => row._id), [3]);
  });

  const dirs: string[] = [];
  after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const available = (command: string, args: string[]) => spawnSync(command, args, { encoding: "utf8" }).status === 0;

  function run(lang: "python" | "r", action: "dedupe" | "flag") {
    const dir = mkdtempSync(path.join(tmpdir(), "dataclira-dup-"));
    dirs.push(dir);
    const csv = tableToCsvParts(tableFromRows(rows), Uint32Array.from(rows.keys()), columns).join("");
    writeFileSync(path.join(dir, SCRIPT_DATA_FILE), `﻿${csv}`);
    let script = generateScript([rule(action)], codebook, lang, [], [], { sourceColumns: columns, stamp: "2026-01-01" });
    if (lang === "r") script = script.replace("library(tidyverse)", "suppressMessages({library(dplyr); library(readr)})");
    const file = lang === "r" ? "clean.R" : "clean.py";
    writeFileSync(path.join(dir, file), script);
    const result =
      lang === "r"
        ? spawnSync("Rscript", ["--vanilla", file], { cwd: dir, encoding: "utf8" })
        : spawnSync("python3", ["-I", file], { cwd: dir, encoding: "utf8" });
    assert.equal(result.status, 0, `${lang} a échoué :\n${result.stderr}`);
    const out = Papa.parse<Record<string, string>>(
      readFileSync(path.join(dir, "data_cleaned.csv"), "utf8").replace(/^﻿/, ""),
      { header: true, skipEmptyLines: true },
    ).data;
    if (action === "dedupe") {
      assert.deepEqual(out.map((row) => Number(row.pb_mm)), [120, 131, 129, 140, 133], lang);
    } else {
      const flag = Object.keys(out[0]).find((name) => /dup_flag/.test(name))!;
      assert.deepEqual(out.map((row) => Number(row[flag])), [0, 0, 1, 0, 0, 0], lang);
    }
  }

  const hasPython = available("python3", ["-c", "import pandas"]);
  const hasR = available("Rscript", ["-e", "library(dplyr)"]);
  it("Python : même résultat que le moteur", { skip: !hasPython && "pandas absent" }, () => {
    run("python", "dedupe");
    run("python", "flag");
  });
  it("R : même résultat que le moteur", { skip: !hasR && "dplyr absent" }, () => {
    run("r", "dedupe");
    run("r", "flag");
  });
  it("Stata et SPSS : la clé vide est exclue", () => {
    const stata = generateScript([rule("dedupe")], codebook, "stata", [], []);
    assert.match(stata, /gen byte \S*nokey\S* = missing\(child_id\)/);
    assert.match(stata, /_n > 1 & !\S*nokey/);
    const spss = generateScript([rule("dedupe")], codebook, "spss", [], []);
    assert.match(spss, /SELECT IF \S+ OR \(child_id = ""\)\./);
  });
});
