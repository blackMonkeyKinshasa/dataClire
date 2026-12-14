/**
 * Cas de conformité du langage d'opérations (packages/pipeline-spec/fixtures).
 *
 * Utilisé par `conformance.test.ts` (vérification) et `scripts/update-fixtures.ts`
 * (régénération des résultats attendus). Node uniquement : jamais importé par l'interface.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseCsv } from "@/lib/engine/parse";
import { tableFromRows } from "@/lib/engine/table";
import { applyPipelineToTable } from "@/lib/engine/wrangle";
import type {
  CellPatch,
  CellValue,
  CleaningRule,
  CodebookVariable,
  DataRow,
  DerivedVariable,
} from "@/types";

export interface PipelineDocument {
  dsl_version: string;
  codebook: CodebookVariable[];
  rules: CleaningRule[];
  derived?: DerivedVariable[];
  patches?: CellPatch[];
}

export interface RowSnapshot {
  _id: number;
  values: Record<string, CellValue>;
  flags: string[];
  anomalies: string[];
}

export interface Fixture {
  name: string;
  dir: string;
  csv: string;
  pipeline: PipelineDocument;
  expectedPath: string;
}

/** Remonte depuis le répertoire courant jusqu'à trouver `packages/pipeline-spec`. */
export function specDir(start = process.cwd()): string {
  let dir = path.resolve(start);
  for (;;) {
    const candidate = path.join(dir, "packages", "pipeline-spec");
    if (existsSync(path.join(candidate, "schema"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("packages/pipeline-spec introuvable depuis " + start);
    dir = parent;
  }
}

export function loadSchema(): object {
  return JSON.parse(
    readFileSync(path.join(specDir(), "schema", "pipeline.v1.schema.json"), "utf8"),
  ) as object;
}

export function listFixtures(): Fixture[] {
  const root = path.join(specDir(), "fixtures");
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const dir = path.join(root, name);
      return {
        name,
        dir,
        csv: readFileSync(path.join(dir, "input.csv"), "utf8"),
        pipeline: JSON.parse(readFileSync(path.join(dir, "pipeline.json"), "utf8")) as PipelineDocument,
        expectedPath: path.join(dir, "expected.json"),
      };
    });
}

/** Les bornes `null` du JSON sont transmises telles quelles : c'est le cas réel après rechargement. */
export function runFixture(fixture: Fixture): RowSnapshot[] {
  const { rows } = parseCsv(fixture.csv);
  const output = applyPipelineToTable(tableFromRows(rows), {
    codebook: fixture.pipeline.codebook,
    rules: fixture.pipeline.rules,
    derived: fixture.pipeline.derived ?? [],
    patches: fixture.pipeline.patches ?? [],
  });
  return output.map(snapshotRow);
}

function snapshotRow(row: DataRow): RowSnapshot {
  const values: Record<string, CellValue> = {};
  for (const key of Object.keys(row)) {
    if (key.startsWith("_")) continue;
    const value = row[key];
    values[key] = Array.isArray(value) ? value.join("|") : (value as CellValue);
  }
  return { _id: row._id, values, flags: [...row._flags], anomalies: [...row._anomalies] };
}

/** Écart numérique toléré : 1e-9 × max(1, |attendu|). Tout le reste : égalité stricte. */
export function assertConforms(actual: unknown, expected: unknown, where = "$"): void {
  if (typeof expected === "number" && typeof actual === "number") {
    const tolerance = 1e-9 * Math.max(1, Math.abs(expected));
    if (Math.abs(actual - expected) > tolerance) {
      throw new Error(`${where} : ${actual} au lieu de ${expected}`);
    }
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      throw new Error(`${where} : ${JSON.stringify(actual)} au lieu de ${JSON.stringify(expected)}`);
    }
    expected.forEach((item, index) => assertConforms(actual[index], item, `${where}[${index}]`));
    return;
  }
  if (expected !== null && typeof expected === "object") {
    if (actual === null || typeof actual !== "object" || Array.isArray(actual)) {
      throw new Error(`${where} : objet attendu, reçu ${JSON.stringify(actual)}`);
    }
    const actualKeys = Object.keys(actual).sort();
    const expectedKeys = Object.keys(expected).sort();
    if (actualKeys.join("\u0000") !== expectedKeys.join("\u0000")) {
      throw new Error(`${where} : clés ${actualKeys.join(", ")} au lieu de ${expectedKeys.join(", ")}`);
    }
    for (const key of expectedKeys) {
      assertConforms(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
        `${where}.${key}`,
      );
    }
    return;
  }
  if (actual !== expected) {
    throw new Error(`${where} : ${JSON.stringify(actual)} au lieu de ${JSON.stringify(expected)}`);
  }
}
