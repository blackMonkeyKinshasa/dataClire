import type { CodebookVariable, DataRow, VariableRole, VariableType } from "@/types";
import { frequencyTable } from "@/lib/engine/stats";

const ROLE_HINTS: Array<[RegExp, VariableRole]> = [
  [/(id|uuid|code_sujet|subject|participant)/, "ID"],
  [/(age|sex|gender|genre|country|pays|education)/, "Demographic"],
  [/(income|revenu|wealth|salary)/, "Economic"],
  [/(school|scolar|education_years)/, "Socioeconomic"],
  [/(score|outcome|satisfaction|result)/, "Outcome"],
  [/(treat|bras|arm|group|intervention)/, "Experimental"],
  [/(consent|ethics|ethical)/, "Ethics"],
];

const SENTINELS = [-99, -999, 99, 999, 9999, -88, 88];

function inferType(rows: DataRow[], name: string): VariableType {
  const values = rows.map((row) => row[name]).filter((value) => value !== null && value !== "");
  if (!values.length) return "text";
  if (/(id|uuid)/i.test(name)) return "id";
  const numericShare =
    values.filter((value) => typeof value === "number" || /^-?\d+(\.\d+)?$/.test(String(value))).length /
    values.length;
  const unique = new Set(values.map(String));
  if (unique.size <= 2 && numericShare > 0.8) return "binary";
  if (values.every((value) => /^\d{4}-\d{2}-\d{2}/.test(String(value)))) return "date";
  if (numericShare > 0.85) return unique.size <= 12 && unique.size / values.length < 0.3 ? "categorical" : "numeric";
  if (unique.size <= 12) return "categorical";
  return "text";
}

function inferRole(name: string, type: VariableType): VariableRole {
  for (const [pattern, role] of ROLE_HINTS) {
    if (pattern.test(name)) return role;
  }
  if (type === "id") return "ID";
  return "Other";
}

function inferMissing(rows: DataRow[], name: string) {
  const found = new Set<string | number>();
  for (const row of rows) {
    const value = row[name];
    if (typeof value === "number" && SENTINELS.includes(value)) found.add(value);
    if (typeof value === "string" && ["NA", "N/A", "Unknown", "unknown"].includes(value)) found.add(value);
  }
  return [...found];
}

export function inferCodebook(rows: DataRow[]): CodebookVariable[] {
  if (!rows.length) return [];
  const columns = Object.keys(rows[0]).filter((key) => !key.startsWith("_"));
  return columns.map((name) => {
    const type = inferType(rows, name);
    const freqs = frequencyTable(rows, name, 20);
    return {
      name,
      label: name.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()),
      type,
      role: inferRole(name, type),
      min: type === "numeric" ? null : undefined,
      max: type === "numeric" ? null : undefined,
      missingValues: inferMissing(rows, name),
      categories: type === "categorical" || type === "binary" ? freqs.map((item) => item.label) : undefined,
    };
  });
}
