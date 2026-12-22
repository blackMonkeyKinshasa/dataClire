import Papa from "papaparse";
import * as XLSX from "xlsx";
import {
  cellOf,
  ColumnBuilder,
  createTable,
  getColumn,
  type ColumnarTable,
  type TableColumn,
} from "@/lib/engine/table";
import type { CellValue, DataRow } from "@/types";
import { HARD_ROW_CAP } from "./limits";
import { tr } from "@/lib/i18n";
import { sniffFileEncoding } from "@/lib/text-encoding";

/** Taille maximale d'un fichier lu dans le navigateur (au-delà : refus avant lecture). */
export const MAX_IMPORT_BYTES = 300 * 1024 * 1024;
export { HARD_ROW_CAP } from "./limits";
export const MAX_COLUMNS = 2_000;
const ACCEPTED_EXTENSIONS = [".csv", ".tsv", ".txt", ".xlsx", ".xls"];

export type ImportCheck = { ok: true } | { ok: false; error: string };

/** Contrôles avant toute lecture (aucun octet chargé si le fichier est refusé). */
export function checkImportFile(file: { name: string; size: number }): ImportCheck {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return { ok: false, error: tr("Format non pris en charge (CSV, TSV ou Excel uniquement).", "Unsupported format (CSV, TSV or Excel only).") };
  }
  if (file.size === 0) return { ok: false, error: tr("Le fichier est vide.", "The file is empty.") };
  if (file.size > MAX_IMPORT_BYTES) {
    const mb = Math.round(MAX_IMPORT_BYTES / 1024 / 1024);
    return { ok: false, error: tr(`Fichier trop volumineux (limite ${mb} Mo pour un traitement local).`, `File too large (${mb} MB limit for local processing).`) };
  }
  return { ok: true };
}

function normalizeHeader(value: string, index: number) {
  const cleaned = value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || `var_${index + 1}`;
}

/**
 * Noms de variables sûrs et uniques. Deux en-têtes qui se normalisent pareil
 * (« Âge » / « âge », « id » / « _id ») s'écrasaient : on suffixe `_2`, `_3`…
 * Les underscores de tête sont retirés, ce qui neutralise `__proto__` et les
 * colonnes techniques `_id` / `_flags` / `_anomalies`.
 */
export function normalizeHeaders(headers: unknown[]): string[] {
  const used = new Set<string>();
  return headers.map((header, index) => {
    const base = normalizeHeader(String(header ?? ""), index);
    let name = base;
    let suffix = 2;
    while (used.has(name)) {
      name = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(name);
    return name;
  });
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function dateToText(date: Date): string | null {
  if (Number.isNaN(date.getTime())) return null;
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const hasTime = date.getHours() || date.getMinutes() || date.getSeconds();
  return hasTime ? `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
}

/**
 * Conversion prudente d'une cellule importée.
 * - `"007"`, `"0243…"` restent du texte (codes, téléphones, codes postaux)
 * - plus de 15 chiffres significatifs : texte (un double perdrait des chiffres — IMEI, n° de compte)
 * - dates Excel → `AAAA-MM-JJ` (détectables comme dates)
 */
export function coerceValue(value: unknown): CellValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (value instanceof Date) return dateToText(value);
  const text = String(value).trim();
  if (text === "") return null;
  const lower = text.toLowerCase();
  if (lower === "na" || lower === "null") return null;
  if (/^(true|false|oui|non|yes|no)$/.test(lower)) return /^(true|oui|yes)$/.test(lower);
  const numeric = text.replace(",", ".");
  if (/^-?\d+(\.\d+)?$/.test(numeric)) {
    const unsigned = numeric.replace(/^-/, "");
    if (/^0\d/.test(unsigned)) return text;
    if (unsigned.replace(".", "").replace(/^0+/, "").length > 15) return text;
    return Number(numeric);
  }
  return text;
}

function isBlankLine(line: unknown[]) {
  return !line.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== "");
}

export function rowsFromMatrix(headers: unknown[], matrix: unknown[][]): DataRow[] {
  const names = normalizeHeaders(headers);
  return matrix
    .filter((line) => !isBlankLine(line))
    .map((line, index) => {
      const row: DataRow = { _id: index + 1, _anomalies: [], _flags: [] };
      names.forEach((name, col) => {
        row[name] = coerceValue(line[col]);
      });
      return row;
    });
}

/** Matrice (lignes déjà filtrées) → table colonnaire, sans objets ligne intermédiaires. */
export function matrixToTable(headers: unknown[], body: unknown[][]): ColumnarTable {
  const names = normalizeHeaders(headers.slice(0, MAX_COLUMNS));
  const builders = names.map(() => new ColumnBuilder(body.length));
  const ids = new Float64Array(body.length);
  body.forEach((line, index) => {
    ids[index] = index + 1;
    for (let c = 0; c < names.length; c += 1) builders[c].set(index, coerceValue(line[c]));
  });
  const columns: Record<string, TableColumn> = Object.create(null);
  names.forEach((name, c) => {
    columns[name] = builders[c].build();
  });
  return createTable(names, columns, ids);
}

export function parseCsv(text: string): { columns: string[]; rows: DataRow[] } {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  const [headerLine, ...body] = parsed.data.filter((line) => line.length > 0);
  if (!headerLine) return { columns: [], rows: [] };
  const rows = rowsFromMatrix(headerLine, body);
  return { columns: Object.keys(rows[0] ?? {}).filter((key) => !key.startsWith("_")), rows };
}

export interface MatrixRead {
  headers: unknown[];
  body: unknown[][];
  /** Nombre total de lignes de données non vides dans le fichier (même au-delà du plafond). */
  totalRows: number;
}

function isDelimitedText(file: { name: string; type: string }) {
  const name = file.name.toLowerCase();
  return name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt") || file.type.includes("csv");
}

/** CSV en flux : seules `maxRows` lignes sont gardées en mémoire, les suivantes sont comptées. */
async function readDelimited(file: File, maxRows: number): Promise<MatrixRead> {
  // Encodage reconnu sur le début du fichier (CSV d'Excel en Windows-1252, UTF-16…).
  const encoding = await sniffFileEncoding(file);
  return new Promise((resolve, reject) => {
    let headers: unknown[] | null = null;
    const body: unknown[][] = [];
    let totalRows = 0;
    Papa.parse<string[]>(file, {
      encoding,
      skipEmptyLines: "greedy",
      step: (result) => {
        const line = result.data;
        if (!Array.isArray(line) || isBlankLine(line)) return;
        if (!headers) {
          headers = line;
          return;
        }
        totalRows += 1;
        if (body.length < maxRows) body.push(line);
      },
      complete: () => resolve({ headers: headers ?? [], body, totalRows }),
      error: (error) => reject(error),
    });
  });
}

/**
 * Excel : `sheetRows` borne l'analyse au plafond (SheetJS ne lit pas au-delà),
 * `!fullref` donne la taille réelle pour le message de troncature.
 */
export function readWorkbookMatrix(buffer: ArrayBuffer, maxRows: number): MatrixRead {
  const workbook = XLSX.read(buffer, {
    type: "array",
    cellDates: true,
    sheetRows: maxRows + 1,
    // Ni formules, ni HTML, ni styles : seulement les valeurs.
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
  });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return { headers: [], body: [], totalRows: 0 };
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  const [headers = [], ...rest] = matrix;
  const body = rest.filter((line) => !isBlankLine(line));
  const fullRef = (sheet["!fullref"] as string | undefined) ?? (sheet["!ref"] as string | undefined);
  let totalRows = body.length;
  if (fullRef) {
    const declared = XLSX.utils.decode_range(fullRef).e.r; // index 0 = en-tête
    if (declared > body.length) totalRows = declared;
  }
  return { headers, body: body.slice(0, maxRows), totalRows };
}

export async function readMatrixFile(file: File, maxRows: number): Promise<MatrixRead> {
  if (isDelimitedText(file)) return readDelimited(file, maxRows);
  return readWorkbookMatrix(await file.arrayBuffer(), maxRows);
}

export interface ParsedTable {
  table: ColumnarTable;
  totalRows: number;
}

export async function parseFileToTable(file: File, maxRows: number): Promise<ParsedTable> {
  const cap = Math.max(1, Math.min(maxRows, HARD_ROW_CAP));
  const { headers, body, totalRows } = await readMatrixFile(file, cap);
  return { table: matrixToTable(headers, body), totalRows };
}

export function publicRows(rows: DataRow[], columns: string[]) {
  return rows.map((row) => {
    const next: Record<string, CellValue> = {};
    for (const column of columns) {
      const value = row[column];
      next[column] = Array.isArray(value) ? value.join("|") : (value as CellValue);
    }
    return next;
  });
}

export function compliantRows(rows: DataRow[]) {
  return rows.filter((row) => row._anomalies.length === 0);
}

/**
 * `escapeFormulae` : une cellule commençant par `=`, `+`, `-`, `@`, tabulation ou retour
 * chariot est préfixée d'une apostrophe — empêche l'injection de formules quand le CSV
 * est rouvert dans Excel / LibreOffice (données de terrain non fiables).
 */
export function toCsv(rows: DataRow[], columns: string[]) {
  return Papa.unparse(publicRows(rows, columns), { columns, escapeFormulae: true });
}

export function toXlsx(rows: DataRow[], columns: string[]) {
  const sheet = XLSX.utils.json_to_sheet(publicRows(rows, columns), { header: columns });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "cleaned");
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** Même échappement que `Papa.unparse(…, { escapeFormulae: true })`. */
function csvField(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return String(value);
  let text = value;
  let quote = false;
  if (FORMULA_START.test(text)) {
    text = `'${text}`;
    quote = true;
  }
  if (quote || /[",\r\n]/.test(text) || text.startsWith(" ") || text.endsWith(" ")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Export CSV directement depuis les colonnes : aucune ligne objet, et le fichier est
 * assemblé par morceaux (Blob) plutôt qu'en une seule chaîne géante.
 */
export function tableToCsvParts(
  table: ColumnarTable,
  indices: ArrayLike<number>,
  columns: string[],
): string[] {
  const cols = columns.map((name) => getColumn(table, name));
  const parts: string[] = [columns.map((name) => csvField(name)).join(",")];
  const CHUNK = 2000;
  let buffer: string[] = [];
  for (let k = 0; k < indices.length; k += 1) {
    const index = indices[k];
    const fields = new Array<string>(cols.length);
    for (let c = 0; c < cols.length; c += 1) {
      const column = cols[c];
      fields[c] = column ? csvField(cellOf(column, index)) : "";
    }
    buffer.push(fields.join(","));
    if (buffer.length === CHUNK) {
      parts.push(buffer.join("\r\n"));
      buffer = [];
    }
  }
  if (buffer.length) parts.push(buffer.join("\r\n"));
  // Séparateur de ligne entre morceaux ; le Blob les assemble sans chaîne intermédiaire.
  return parts.map((part, index) => (index < parts.length - 1 ? `${part}\r\n` : part));
}

export function tableToXlsx(table: ColumnarTable, indices: ArrayLike<number>, columns: string[]) {
  const cols = columns.map((name) => getColumn(table, name));
  const aoa: CellValue[][] = [columns];
  for (let k = 0; k < indices.length; k += 1) {
    const index = indices[k];
    aoa.push(cols.map((column) => (column ? cellOf(column, index) : null)));
  }
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "cleaned");
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
