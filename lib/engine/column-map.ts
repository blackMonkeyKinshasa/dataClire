import Papa from "papaparse";
import * as XLSX from "xlsx";
import type {
  CellValue,
  CleaningRule,
  CodebookVariable,
  DataRow,
  DerivedVariable,
  Project,
  ReportDocument,
} from "@/types";

export type ColumnRename = { from: string; to: string };

const FROM_ALIASES = [
  "from",
  "actuel",
  "ancienne",
  "ancien",
  "old",
  "source",
  "original",
  "kobo",
  "variable",
  "name",
  "colonne",
  "col",
];
const TO_ALIASES = [
  "to",
  "nouveau",
  "nouvelle",
  "new",
  "cible",
  "rename",
  "renamed",
  "target",
  "nom",
  "name_new",
  "recode",
];

const RULE_VAR_KEYS = new Set(["variable2", "thenVar", "ifVar", "idVar", "orderVar"]);

function cellText(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function headerKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
}

export function sanitizeColumnName(value: string) {
  const cleaned = value
    .trim()
    .replace(/[^\p{L}\p{N}_]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned;
}

function pickColumn(headers: string[], aliases: string[]) {
  const normalized = headers.map((header) => headerKey(header));
  for (const alias of aliases) {
    const index = normalized.indexOf(alias);
    if (index >= 0) return index;
  }
  return -1;
}

export function mappingFromMatrix(matrix: unknown[][]): ColumnRename[] {
  const rows = matrix.filter((line) =>
    line.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== ""),
  );
  if (rows.length < 2) return [];
  const headers = rows[0].map((cell) => cellText(cell));
  const fromIndex = pickColumn(headers, FROM_ALIASES);
  const toIndex = pickColumn(headers, TO_ALIASES);
  const hasNamed = fromIndex >= 0 && toIndex >= 0 && fromIndex !== toIndex;
  const left = hasNamed ? fromIndex : 0;
  const right = hasNamed ? toIndex : 1;
  if (headers.length < 2) return [];

  const pairs: ColumnRename[] = [];
  const seen = new Set<string>();
  for (const line of rows.slice(1)) {
    const from = cellText(line[left]);
    const to = sanitizeColumnName(cellText(line[right]));
    if (!from || !to || from === to) continue;
    const key = from.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ from, to });
  }
  return pairs;
}

export function parseColumnMappingCsv(text: string): ColumnRename[] {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  return mappingFromMatrix(parsed.data);
}

export async function parseColumnMappingFile(file: File): Promise<ColumnRename[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".tsv") || file.type.includes("csv")) {
    return parseColumnMappingCsv(await file.text());
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
  });
  return mappingFromMatrix(matrix);
}

export function mappingTemplateCsv(codebook: CodebookVariable[]) {
  const lines = ["actuel,nouveau", ...codebook.map((variable) => `${variable.name},`)];
  return lines.join("\n");
}

export function resolveSourceName(from: string, codebook: CodebookVariable[]) {
  const exact = codebook.find((variable) => variable.name === from);
  if (exact) return exact.name;
  const lower = from.trim().toLowerCase();
  const byName = codebook.find((variable) => variable.name.toLowerCase() === lower);
  if (byName) return byName.name;
  const byLabel = codebook.find((variable) => variable.label.trim().toLowerCase() === lower);
  if (byLabel) return byLabel.name;
  const normalized = headerKey(from);
  return codebook.find((variable) => variable.name === normalized)?.name ?? null;
}

function renameKey(name: string | undefined, map: Map<string, string>) {
  if (!name) return name;
  return map.get(name) ?? name;
}

function renameRow(row: DataRow, map: Map<string, string>): DataRow {
  const next: DataRow = { _id: row._id, _anomalies: [...row._anomalies], _flags: [...row._flags] };
  for (const [key, value] of Object.entries(row)) {
    if (key === "_id" || key === "_anomalies" || key === "_flags") continue;
    const dest = map.get(key) ?? key;
    if (dest in next && dest !== key) continue;
    next[dest] = value as CellValue;
  }
  return next;
}

function renameRule(rule: CleaningRule, map: Map<string, string>): CleaningRule {
  const params: CleaningRule["params"] = {};
  for (const [key, value] of Object.entries(rule.params)) {
    if (key === "columns" && Array.isArray(value)) {
      params[key] = value.map((item) => (typeof item === "string" ? (map.get(item) ?? item) : item));
      continue;
    }
    if (RULE_VAR_KEYS.has(key) && typeof value === "string") {
      params[key] = map.get(value) ?? value;
      continue;
    }
    params[key] = value;
  }
  return { ...rule, targetVar: map.get(rule.targetVar) ?? rule.targetVar, params };
}

function renameDerived(item: DerivedVariable, map: Map<string, string>): DerivedVariable {
  return {
    ...item,
    name: item.kind === "who_zscore" ? item.name : (map.get(item.name) ?? item.name),
    sourceVar: map.get(item.sourceVar) ?? item.sourceVar,
    sourceVar2: renameKey(item.sourceVar2, map),
    idVar: renameKey(item.idVar, map),
    orderVar: renameKey(item.orderVar, map),
    sexVar: renameKey(item.sexVar, map),
    ageVar: renameKey(item.ageVar, map),
    weightVar: renameKey(item.weightVar, map),
    heightVar: renameKey(item.heightVar, map),
    muacVar: renameKey(item.muacVar, map),
    measureVar: renameKey(item.measureVar, map),
    oedemaVar: renameKey(item.oedemaVar, map),
  };
}

function renameReport(report: ReportDocument | undefined, map: Map<string, string>) {
  if (!report) return report;
  return {
    ...report,
    featuredVars: report.featuredVars.map((name) => map.get(name) ?? name),
    groups: report.groups.map((group) => ({
      ...group,
      variables: group.variables.map((name) => map.get(name) ?? name),
    })),
    blocks: report.blocks.map((block) => ({
      ...block,
      variable: renameKey(block.variable, map),
      variable2: renameKey(block.variable2, map),
    })),
  };
}

export function applyColumnMapping(project: Project, pairs: ColumnRename[]) {
  const skipped: string[] = [];
  const resolved = new Map<string, string>();
  const candidates: ColumnRename[] = [];

  for (const pair of pairs) {
    const from = resolveSourceName(pair.from, project.codebook);
    const to = sanitizeColumnName(pair.to);
    if (!from) {
      skipped.push(pair.from);
      continue;
    }
    if (!to || to === from) continue;
    if (resolved.has(from) || candidates.some((item) => item.from === from)) continue;
    candidates.push({ from, to });
  }

  const taken = new Set(project.codebook.map((variable) => variable.name));
  for (const item of candidates) taken.delete(item.from);
  for (const item of candidates) {
    if (taken.has(item.to)) {
      skipped.push(`${item.from} → ${item.to} (nom déjà pris)`);
      continue;
    }
    resolved.set(item.from, item.to);
    taken.add(item.to);
  }

  if (resolved.size === 0) {
    return { project, applied: 0, skipped };
  }

  const codebook = project.codebook.map((variable) => ({
    ...variable,
    name: resolved.get(variable.name) ?? variable.name,
  }));
  const rawRows = project.rawRows.map((row) => renameRow(row, resolved));
  const rules = project.rules.map((rule) => renameRule(rule, resolved));
  const derived = (project.derived ?? []).map((item) => renameDerived(item, resolved));
  const patches = (project.patches ?? []).map((patch) => ({
    ...patch,
    matchVar: resolved.get(patch.matchVar) ?? patch.matchVar,
    setVar: resolved.get(patch.setVar) ?? patch.setVar,
  }));
  const report = renameReport(project.report, resolved);

  return {
    project: {
      ...project,
      codebook,
      rawRows,
      rules,
      derived,
      patches,
      report,
      dataset: { ...project.dataset, columnCount: codebook.length },
    },
    applied: resolved.size,
    skipped,
  };
}
