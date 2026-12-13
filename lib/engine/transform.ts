import { detectAnthro } from "@/lib/engine/anthropometry";
import { cellOf, getColumn, type ColumnarTable } from "@/lib/engine/table";
import { tr } from "@/lib/i18n";
import { uid } from "@/lib/utils";
import type { CellValue, CodebookVariable, ColumnTransform, DataRow, TransformOp } from "@/types";

/** Conversions courantes : l'utilisateur choisit « grammes → kg », pas « diviser par 1000 ». */
export type TransformPreset = { id: string; op: TransformOp; value: number; label: () => string };

export const TRANSFORM_PRESETS: TransformPreset[] = [
  { id: "g_kg", op: "divide", value: 1000, label: () => tr("grammes → kg (÷ 1000)", "grams → kg (÷ 1000)") },
  { id: "kg_g", op: "multiply", value: 1000, label: () => tr("kg → grammes (× 1000)", "kg → grams (× 1000)") },
  { id: "m_cm", op: "multiply", value: 100, label: () => tr("mètres → cm (× 100)", "metres → cm (× 100)") },
  { id: "cm_m", op: "divide", value: 100, label: () => tr("cm → mètres (÷ 100)", "cm → metres (÷ 100)") },
  { id: "cm_mm", op: "multiply", value: 10, label: () => tr("cm → mm (× 10)", "cm → mm (× 10)") },
  { id: "mm_cm", op: "divide", value: 10, label: () => tr("mm → cm (÷ 10)", "mm → cm (÷ 10)") },
  { id: "y_m", op: "multiply", value: 12, label: () => tr("années → mois (× 12)", "years → months (× 12)") },
  { id: "m_y", op: "divide", value: 12, label: () => tr("mois → années (÷ 12)", "months → years (÷ 12)") },
  { id: "d_m", op: "divide", value: 30.4375, label: () => tr("jours → mois (÷ 30,4375)", "days → months (÷ 30.4375)") },
];

export function numericValue(value: CellValue | string[] | undefined): number | null {
  if (value === null || value === undefined || value === "" || Array.isArray(value)) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value).trim().replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function matches(transform: ColumnTransform, value: number) {
  if (!transform.when) return true;
  return transform.when.op === "gt" ? value > transform.when.value : value < transform.when.value;
}

/** Résultat sans bruit de virgule flottante (11900 / 1000 = 11.9, pas 11.899999). */
function clean(value: number) {
  return Number(value.toPrecision(12));
}

export function transformValue(transform: ColumnTransform, value: number) {
  if (transform.op === "divide") return transform.value === 0 ? value : clean(value / transform.value);
  if (transform.op === "multiply") return clean(value * transform.value);
  if (transform.op === "add") return clean(value + transform.value);
  const digits = Math.max(0, Math.min(10, Math.round(transform.value)));
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Applique les transformations aux lignes (en place : lignes déjà copiées par le pipeline). */
export function applyTransforms(rows: DataRow[], transforms: ColumnTransform[] = []) {
  if (!transforms.length) return rows;
  for (const row of rows) {
    for (const transform of transforms) {
      if (!(transform.variable in row)) continue;
      const value = numericValue(row[transform.variable]);
      if (value === null || !matches(transform, value)) continue;
      row[transform.variable] = transformValue(transform, value);
    }
  }
  return rows;
}

/** Aperçu sur les données brutes : combien de valeurs changent, et quelques exemples avant → après. */
export function previewTransform(table: ColumnarTable, transform: ColumnTransform, others: ColumnTransform[] = []) {
  const column = getColumn(table, transform.variable);
  let changed = 0;
  let numeric = 0;
  const examples: Array<{ before: number; after: number }> = [];
  if (!column) return { changed, numeric, examples };
  const earlier = others.filter((item) => item.variable === transform.variable && item.id !== transform.id);
  for (let index = 0; index < table.rowCount; index += 1) {
    let value = numericValue(cellOf(column, index));
    if (value === null) continue;
    for (const item of earlier) if (matches(item, value)) value = transformValue(item, value);
    numeric += 1;
    if (!matches(transform, value)) continue;
    const after = transformValue(transform, value);
    if (after === value) continue;
    changed += 1;
    if (examples.length < 4 && !examples.some((example) => example.before === value)) examples.push({ before: value, after });
  }
  return { changed, numeric, examples };
}

export function newTransform(input: Omit<ColumnTransform, "id">): ColumnTransform {
  return { id: uid("tfm"), ...input };
}

export function describeTransform(transform: ColumnTransform) {
  const sign = { divide: "÷", multiply: "×", add: "+", round: "" }[transform.op];
  const core =
    transform.op === "round"
      ? tr(`arrondi à ${transform.value} décimale(s)`, `rounded to ${transform.value} decimal(s)`)
      : `${sign} ${String(transform.value).replace(".", tr(",", "."))}`;
  const when = transform.when
    ? tr(
        ` si la valeur est ${transform.when.op === "gt" ? ">" : "<"} ${transform.when.value}`,
        ` if the value is ${transform.when.op === "gt" ? ">" : "<"} ${transform.when.value}`,
      )
    : "";
  return `${transform.variable} ${core}${when}${transform.note ? ` (${transform.note})` : ""}`;
}

/**
 * Valeurs probablement saisies dans la mauvaise unité, pour les mesures anthropométriques :
 * poids en grammes (> 100 « kg »), taille en mètres (< 3 « cm »), PB en cm (< 30 « mm »).
 */
export function suggestUnitFixes(table: ColumnarTable, codebook: CodebookVariable[]) {
  const suggestions: Array<{ transform: Omit<ColumnTransform, "id">; count: number; reason: string }> = [];
  for (const variable of codebook) {
    if (variable.type !== "numeric") continue;
    const spec = detectAnthro(variable.name);
    if (!spec) continue;
    let candidate: Omit<ColumnTransform, "id"> | null = null;
    let reason = "";
    if (spec.kind === "weight" && spec.unit !== "g") {
      candidate = { variable: variable.name, op: "divide", value: 1000, when: { op: "gt", value: 100 }, note: tr("grammes → kg", "grams → kg") };
      reason = tr("poids au-dessus de 100 : sans doute saisis en grammes", "weights above 100: probably entered in grams");
    } else if (spec.kind === "height" && spec.unit !== "m") {
      candidate = { variable: variable.name, op: "multiply", value: 100, when: { op: "lt", value: 3 }, note: tr("mètres → cm", "metres → cm") };
      reason = tr("tailles sous 3 : sans doute saisies en mètres", "heights below 3: probably entered in metres");
    } else if (spec.kind === "muac" && spec.unit !== "cm") {
      candidate = { variable: variable.name, op: "multiply", value: 10, when: { op: "lt", value: 30 }, note: tr("cm → mm", "cm → mm") };
      reason = tr("PB sous 30 : sans doute saisis en cm", "MUAC below 30: probably entered in cm");
    }
    if (!candidate) continue;
    const { changed } = previewTransform(table, { id: "suggest", ...candidate });
    if (changed > 0) suggestions.push({ transform: candidate, count: changed, reason });
  }
  return suggestions;
}
