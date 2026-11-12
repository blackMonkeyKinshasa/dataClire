import Papa from "papaparse";
import * as XLSX from "xlsx";
import type { CellValue, DataRow } from "@/types";

function normalizeHeader(value: string, index: number) {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || `var_${index + 1}`;
}

function coerceValue(value: unknown): CellValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  const text = String(value).trim();
  if (text === "" || text.toLowerCase() === "na" || text.toLowerCase() === "null") {
    return null;
  }
  if (/^(true|false|oui|non|yes|no)$/i.test(text)) {
    return /^(true|oui|yes)$/i.test(text);
  }
  const numeric = text.replace(",", ".");
  if (/^-?\d+(\.\d+)?$/.test(numeric)) return Number(numeric);
  return text;
}

export function rowsFromMatrix(headers: string[], matrix: unknown[][]): DataRow[] {
  const names = headers.map((header, index) => normalizeHeader(header, index));
  return matrix
    .filter((line) => line.some((cell) => cell !== undefined && cell !== null && String(cell).trim() !== ""))
    .map((line, index) => {
      const row: DataRow = { _id: index + 1, _anomalies: [], _flags: [] };
      names.forEach((name, col) => {
        row[name] = coerceValue(line[col]);
      });
      return row;
    });
}

export function parseCsv(text: string): { columns: string[]; rows: DataRow[] } {
  const parsed = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
  });
  const [headerLine, ...body] = parsed.data.filter((line) => line.length > 0);
  if (!headerLine) return { columns: [], rows: [] };
  const rows = rowsFromMatrix(headerLine, body);
  return { columns: Object.keys(rows[0] ?? {}).filter((key) => !key.startsWith("_")), rows };
}

export async function parseSpreadsheet(file: File): Promise<{ columns: string[]; rows: DataRow[] }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".tsv") || file.type.includes("csv")) {
    const text = await file.text();
    return parseCsv(text);
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
  });
  const [headers, ...body] = matrix;
  if (!headers) return { columns: [], rows: [] };
  const rows = rowsFromMatrix(headers.map((cell) => String(cell ?? "")), body);
  return { columns: Object.keys(rows[0] ?? {}).filter((key) => !key.startsWith("_")), rows };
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

export function toCsv(rows: DataRow[], columns: string[]) {
  return Papa.unparse(publicRows(rows, columns));
}

export function toXlsx(rows: DataRow[], columns: string[]) {
  const sheet = XLSX.utils.json_to_sheet(publicRows(rows, columns));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "cleaned");
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
