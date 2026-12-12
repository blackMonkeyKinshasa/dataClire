import { anthroKindFromName, classifyAcuteMalnutrition, type AnthroKind } from "@/lib/engine/anthropometry";
import { evaluateFormula } from "@/lib/engine/formula";
import { withCell } from "@/lib/engine/row";
import { tr, withEnglish } from "@/lib/i18n";
import { uid } from "@/lib/utils";
import type {
  CellValue,
  CleaningRule,
  CodebookVariable,
  CompareOp,
  DataRow,
  DerivedKind,
  DerivedVariable,
  LogicOp,
} from "@/types";

export const WHO_LIMITS = {
  haz: { min: -6, max: 6, label: "HAZ (taille-âge)" },
  waz: { min: -6, max: 5, label: "WAZ (poids-âge)" },
  whz: { min: -5, max: 5, label: "WHZ (poids-taille)" },
  bmiz: { min: -5, max: 5, label: "BMIZ (IMC-âge)" },
  acaz: { min: -5, max: 5, label: "ACAZ (PB-âge)" },
} as const;

export const WHO_Z_COLUMNS: Array<{ name: keyof typeof WHO_LIMITS; label: string }> = [
  { name: "haz", label: "HAZ (taille-âge OMS 2006)" },
  { name: "waz", label: "WAZ (poids-âge OMS 2006)" },
  { name: "whz", label: "WHZ (poids-taille OMS 2006)" },
  { name: "bmiz", label: "BMIZ (IMC-âge OMS 2006)" },
  { name: "acaz", label: "ACAZ (PB-âge OMS 2006)" },
];

const WHO_LABEL_EN: Record<keyof typeof WHO_LIMITS, string> = {
  haz: "HAZ (height-for-age)",
  waz: "WAZ (weight-for-age)",
  whz: "WHZ (weight-for-height)",
  bmiz: "BMIZ (BMI-for-age)",
  acaz: "ACAZ (MUAC-for-age)",
};
for (const key of Object.keys(WHO_LIMITS) as Array<keyof typeof WHO_LIMITS>) {
  withEnglish(WHO_LIMITS[key], { label: WHO_LABEL_EN[key] });
}
for (const column of WHO_Z_COLUMNS) withEnglish(column, { label: `${WHO_LABEL_EN[column.name]}, WHO 2006` });

export function scalarParam(
  value: string | number | boolean | Array<string | number> | undefined,
): string | number | boolean | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function numericCell(value: CellValue | number | string[]): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.replace(",", "."));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function isMissingCell(value: CellValue | number | string[]) {
  return value === null || value === undefined || value === "";
}

export function orderCell(value: CellValue | number | string[]): number {
  const n = numericCell(value);
  if (n !== null) return n;
  if (typeof value === "string") {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return time;
  }
  return Number.NaN;
}

export function matchLogic(
  value: CellValue | number | string[],
  op: LogicOp,
  expected?: string | number | boolean,
) {
  if (op === "missing") return isMissingCell(value);
  if (op === "not_missing") return !isMissingCell(value);
  const left = numericCell(value);
  const right = numericCell(expected as CellValue);
  if (op === "eq") return String(value ?? "") === String(expected ?? "");
  if (op === "neq") return String(value ?? "") !== String(expected ?? "");
  if (left === null || right === null) return false;
  if (op === "lt") return left < right;
  if (op === "gt") return left > right;
  if (op === "lte") return left <= right;
  if (op === "gte") return left >= right;
  return false;
}

export function groupSorted(rows: DataRow[], idVar: string, orderVar: string) {
  const groups = new Map<string, DataRow[]>();
  for (const row of rows) {
    const key = String(row[idVar] ?? "");
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  for (const list of groups.values()) {
    list.sort(
      (a, b) => orderCell(a[orderVar]) - orderCell(b[orderVar]) || a._id - b._id,
    );
  }
  return groups;
}

/** Index « ligne → visite précédente » construit une fois par regroupement (O(1) par appel). */
const previousIndexCache = new WeakMap<Map<string, DataRow[]>, Map<string, DataRow | null>>();

export function previousInGroup(
  groups: Map<string, DataRow[]>,
  row: DataRow,
  idVar: string,
) {
  let index = previousIndexCache.get(groups);
  if (!index) {
    index = new Map();
    for (const [groupKey, list] of groups) {
      list.forEach((item, position) => {
        index!.set(`${groupKey}\u0000${item._id}`, position > 0 ? list[position - 1] : null);
      });
    }
    previousIndexCache.set(groups, index);
  }
  return index.get(`${String(row[idVar] ?? "")}\u0000${row._id}`) ?? null;
}

export function pick(codebook: CodebookVariable[], aliases: string[]) {
  const lower = aliases.map((alias) => alias.toLowerCase());
  for (const alias of lower) {
    const exact = codebook.find((variable) => variable.name.toLowerCase() === alias);
    if (exact) return exact.name;
  }
  for (const alias of lower) {
    if (alias.length < 4) continue;
    const partial = codebook.find((variable) => variable.name.toLowerCase().includes(alias));
    if (partial) return partial.name;
  }
  return undefined;
}

/** Mapping utilisateur (clé de slot → nom de colonne). Chaîne vide = ignorer le slot. */
export type EngineMapping = Record<string, string>;

export function resolveEngineVar(
  codebook: CodebookVariable[],
  mapping: EngineMapping | undefined,
  key: string,
  aliases: string[],
): string | undefined {
  if (mapping && Object.prototype.hasOwnProperty.call(mapping, key)) {
    const value = mapping[key]?.trim();
    if (!value) return undefined;
    return codebook.some((item) => item.name === value) ? value : undefined;
  }
  return pick(codebook, aliases) ?? pickByAnthroKind(codebook, key);
}

const ANTHRO_SLOT_KINDS = new Set<string>(["age", "sex", "weight", "height", "muac", "oedema", "whz", "haz", "waz"]);

/** Repli : colonne reconnue comme mesure anthropométrique (« Périmètre brachial (mm) », « Poids enfant »…). */
function pickByAnthroKind(codebook: CodebookVariable[], key: string) {
  if (!ANTHRO_SLOT_KINDS.has(key)) return undefined;
  return codebook.find((variable) => anthroKindFromName(variable.name) === (key as AnthroKind))?.name;
}

export function resolveEngineVars(
  codebook: CodebookVariable[],
  mapping: EngineMapping | undefined,
  key: string,
  fallback: string[],
): string[] {
  if (mapping && Object.prototype.hasOwnProperty.call(mapping, key)) {
    return mapping[key]
      .split(",")
      .map((item) => item.trim())
      .filter((name) => codebook.some((item) => item.name === name));
  }
  return fallback.filter((name) => codebook.some((item) => item.name === name));
}

export function nutritionPresets(
  codebook: CodebookVariable[],
  idVar: string,
  orderVar: string,
  mapping?: EngineMapping,
): { rules: CleaningRule[]; derived: DerivedVariable[] } {
  const weight = resolveEngineVar(codebook, mapping, "weight", ["weight", "poids"]);
  const height = resolveEngineVar(codebook, mapping, "height", ["height", "taille"]);
  const muac = resolveEngineVar(codebook, mapping, "muac", ["muac", "pb", "perimetre_brachial"]);
  const weight1 = resolveEngineVar(codebook, mapping, "weight1", ["weight1st", "poids1", "weight_1"]);
  const weight2 = resolveEngineVar(codebook, mapping, "weight2", ["weight2nd", "poids2", "weight_2"]);
  const height1 = resolveEngineVar(codebook, mapping, "height1", ["height1st", "taille1", "height_1"]);
  const height2 = resolveEngineVar(codebook, mapping, "height2", ["height2nd", "taille2", "height_2"]);
  const muac1 = resolveEngineVar(codebook, mapping, "muac1", ["muac1st", "pb1", "muac_1"]);
  const muac2 = resolveEngineVar(codebook, mapping, "muac2", ["muac2nd", "pb2", "muac_2"]);
  const presence = resolveEngineVar(codebook, mapping, "presence", ["presence"]);
  const absence = resolveEngineVar(codebook, mapping, "absence", ["absence"]);
  const reason = resolveEngineVar(codebook, mapping, "reason", ["rsn_abs", "raison_abs", "absence_reason"]);
  const haz = resolveEngineVar(codebook, mapping, "haz", ["haz", "haz06"]);
  const waz = resolveEngineVar(codebook, mapping, "waz", ["waz", "waz06"]);
  const whz = resolveEngineVar(codebook, mapping, "whz", ["whz", "whz06"]);
  const bmiz = resolveEngineVar(codebook, mapping, "bmiz", ["bmiz", "bmiz06"]);

  const rules: CleaningRule[] = [];
  const derived: DerivedVariable[] = [];

  function panelRule(
    name: string,
    target: string,
    minDelta: number,
    maxDelta: number,
    scale: number,
    mode: "abs" | "percent",
  ) {
    rules.push({
      id: uid("RULE"),
      name,
      kind: "panel_delta",
      targetVar: target,
      action: "flag",
      params: { idVar, orderVar, minDelta, maxDelta, scale, mode },
      active: true,
    });
  }

  if (weight1 && weight2) {
    rules.push({
      id: uid("RULE"),
      name: tr("Double pesée : |poids1 − poids2| > 0,2 kg", "Double weighing: |weight1 − weight2| > 0.2 kg"),
      kind: "repeat_diff",
      targetVar: weight1,
      action: "flag",
      params: { variable2: weight2, threshold: 0.2 },
      active: true,
    });
  }
  if (height1 && height2) {
    rules.push({
      id: uid("RULE"),
      name: tr("Double toise : |taille1 − taille2| > 0,4 cm", "Double height: |height1 − height2| > 0.4 cm"),
      kind: "repeat_diff",
      targetVar: height1,
      action: "flag",
      params: { variable2: height2, threshold: 0.4 },
      active: true,
    });
  }
  if (muac1 && muac2) {
    rules.push({
      id: uid("RULE"),
      name: tr("Double PB : |MUAC1 − MUAC2| > 4 mm", "Double MUAC: |MUAC1 − MUAC2| > 4 mm"),
      kind: "repeat_diff",
      targetVar: muac1,
      action: "flag",
      params: { variable2: muac2, threshold: 4 },
      active: true,
    });
  }

  if (weight) {
    panelRule(tr("Gain/perte de poids implausible (>700 g ou <−500 g / visite)", "Implausible weight gain/loss (>700 g or <−500 g / visit)"), weight, -500, 700, 1000, "abs");
    panelRule(tr("Variation de poids > 20 % entre visites", "Weight change > 20% between visits"), weight, -20, 20, 1, "percent");
    derived.push({
      id: uid("drv"),
      name: "wgain_g",
      label: tr("Gain de poids depuis la visite précédente (g)", "Weight gain since the previous visit (g)"),
      kind: "lag_delta",
      sourceVar: weight,
      idVar,
      orderVar,
      scale: 1000,
    });
    derived.push({
      id: uid("drv"),
      name: "wgain_w",
      label: tr("Gain de poids (g/kg/jour)", "Weight gain (g/kg/day)"),
      kind: "gain_kgd",
      sourceVar: weight,
      idVar,
      orderVar,
      scale: 7,
    });
    derived.push({
      id: uid("drv"),
      name: `${weight}_adm`,
      label: tr("Poids à l'admission (1re visite)", "Weight at admission (first visit)"),
      kind: "first_by_id",
      sourceVar: weight,
      idVar,
      orderVar,
    });
    derived.push({
      id: uid("drv"),
      name: `${weight}_exit`,
      label: tr("Poids à la sortie (dernière visite)", "Weight at discharge (last visit)"),
      kind: "last_by_id",
      sourceVar: weight,
      idVar,
      orderVar,
    });
  }
  if (muac) {
    panelRule(tr("Gain/perte de PB implausible (>15 mm ou <−10 mm / visite)", "Implausible MUAC gain/loss (>15 mm or <−10 mm / visit)"), muac, -10, 15, 1, "abs");
    derived.push({
      id: uid("drv"),
      name: "mgain_w",
      label: tr("Gain de PB depuis la visite précédente (mm)", "MUAC gain since the previous visit (mm)"),
      kind: "lag_delta",
      sourceVar: muac,
      idVar,
      orderVar,
      scale: 1,
    });
    derived.push({
      id: uid("drv"),
      name: `${muac}_adm`,
      label: tr("PB à l'admission", "MUAC at admission"),
      kind: "first_by_id",
      sourceVar: muac,
      idVar,
      orderVar,
    });
  }
  if (height) {
    panelRule(tr("Variation de taille implausible (>1,5 cm ou <−1 cm / visite)", "Implausible height change (>1.5 cm or <−1 cm / visit)"), height, -1, 1.5, 1, "abs");
    derived.push({
      id: uid("drv"),
      name: "hgain_w",
      label: tr("Gain de taille depuis la visite précédente (cm)", "Height gain since the previous visit (cm)"),
      kind: "lag_delta",
      sourceVar: height,
      idVar,
      orderVar,
      scale: 1,
    });
    derived.push({
      id: uid("drv"),
      name: `${height}_adm`,
      label: tr("Taille à l'admission", "Height at admission"),
      kind: "first_by_id",
      sourceVar: height,
      idVar,
      orderVar,
    });
  }

  if (presence && reason) {
    rules.push({
      id: uid("RULE"),
      name: "Absent sans motif d'absence",
      kind: "logic_if",
      targetVar: presence,
      action: "flag",
      params: { ifOp: "eq", ifValue: 0, thenVar: reason, thenOp: "missing" },
      active: true,
    });
  } else if (absence && reason) {
    rules.push({
      id: uid("RULE"),
      name: "Absent sans motif d'absence",
      kind: "logic_if",
      targetVar: absence,
      action: "flag",
      params: { ifOp: "eq", ifValue: 1, thenVar: reason, thenOp: "missing" },
      active: true,
    });
  }

  const acaz = pick(codebook, ["acaz", "acaz06", "acfa"]);
  const zscores: Array<[keyof typeof WHO_LIMITS, string | undefined]> = [
    ["haz", haz],
    ["waz", waz],
    ["whz", whz],
    ["bmiz", bmiz],
    ["acaz", acaz],
  ];
  for (const [index, variable] of zscores) {
    if (!variable) continue;
    const limits = WHO_LIMITS[index];
    rules.push({
      id: uid("RULE"),
      name: `Flag OMS ${limits.label} hors [${limits.min} ; ${limits.max}]`,
      kind: "who_flag",
      targetVar: variable,
      action: "flag",
      params: { index },
      active: true,
    });
  }

  return { rules, derived };
}

export function applyDerived(rows: DataRow[], derived: DerivedVariable[]): DataRow[] {
  if (!derived.length) return rows;
  let next = rows;

  for (const item of derived) {
    if (item.kind === "who_zscore") continue;

    if (item.kind === "formula") {
      let values: Array<string | number | null>;
      try {
        values = evaluateFormula(item.expression ?? "", next, { idVar: item.idVar, orderVar: item.orderVar });
      } catch {
        // Formule invalide (ex. colonne renommée à la main) : colonne vide plutôt qu'un pipeline cassé.
        values = next.map(() => null);
      }
      next = next.map((row, index) => withCell(row, item.name, values[index]));
      continue;
    }

    if (item.kind === "cmam_status") {
      const muacVar = item.muacVar;
      const whzVar = item.whzVar;
      const oedemaVar = item.oedemaVar;
      next = next.map((row) =>
        withCell(
          row,
          item.name,
          classifyAcuteMalnutrition({
            muac: muacVar ? numericCell(row[muacVar]) : null,
            muacUnit: item.muacUnit,
            whz: whzVar ? numericCell(row[whzVar]) : null,
            oedema: oedemaVar ? row[oedemaVar] : null,
          }),
        ),
      );
      continue;
    }

    if (item.kind === "cut_bin") {
      const cuts = [...(item.cuts ?? [])].sort((a, b) => a - b);
      next = next.map((row) => {
        const value = numericCell(row[item.sourceVar]);
        if (value === null) return withCell(row, item.name, null);
        let bin = 1;
        for (const cut of cuts) {
          if (value >= cut) bin += 1;
        }
        return withCell(row, item.name, bin);
      });
      continue;
    }

    if (item.kind === "date_diff") {
      const other = item.sourceVar2;
      next = next.map((row) => {
        if (!other) return withCell(row, item.name, null);
        const start = orderCell(row[item.sourceVar]);
        const end = orderCell(row[other]);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return withCell(row, item.name, null);
        const days = (end - start) / 86_400_000;
        const value =
          item.unit === "months" ? days / 30.4375 : item.unit === "days" ? days : days / 365.25;
        return withCell(row, item.name, Number.isFinite(value) ? Number(value.toFixed(3)) : null);
      });
      continue;
    }

    if (item.kind === "gain_kgd") {
      const idVar = item.idVar;
      const orderVar = item.orderVar;
      if (!idVar || !orderVar) continue;
      const groups = groupSorted(next, idVar, orderVar);
      const fallbackDays = item.scale && item.scale > 0 ? item.scale : 7;
      const dateVar = item.sourceVar2 || orderVar;
      next = next.map((row) => {
        const prev = previousInGroup(groups, row, idVar);
        const current = numericCell(row[item.sourceVar]);
        const before = prev ? numericCell(prev[item.sourceVar]) : null;
        if (!prev || current === null || before === null || before === 0) {
          return withCell(row, item.name, null);
        }
        const days = intervalDays(prev, row, dateVar, fallbackDays);
        if (days === null || days <= 0) return withCell(row, item.name, null);
        const value = ((current - before) * 1000) / before / days;
        return withCell(row, item.name, Number.isFinite(value) ? Number(value.toFixed(3)) : null);
      });
      continue;
    }

    const idVar = item.idVar;
    const orderVar = item.orderVar;
    if (!idVar || !orderVar) continue;
    const groups = groupSorted(next, idVar, orderVar);

    if (item.kind === "lag_delta" || item.kind === "lag_pct") {
      const scale = item.scale ?? 1;
      next = next.map((row) => {
        const prev = previousInGroup(groups, row, idVar);
        const current = numericCell(row[item.sourceVar]);
        const before = prev ? numericCell(prev[item.sourceVar]) : null;
        if (current === null || before === null) return withCell(row, item.name, null);
        const delta =
          item.kind === "lag_pct" ? ((current - before) / before) * 100 : (current - before) * scale;
        return withCell(row, item.name, Number.isFinite(delta) ? delta : null);
      });
    }

    if (item.kind === "first_by_id" || item.kind === "last_by_id") {
      const values = new Map<string, CellValue>();
      for (const [key, list] of groups) {
        const pickRow = item.kind === "first_by_id" ? list[0] : list[list.length - 1];
        values.set(key, pickRow?.[item.sourceVar] as CellValue);
      }
      next = next.map((row) =>
        withCell(row, item.name, values.get(String(row[idVar] ?? "")) ?? null),
      );
    }
  }

  return next;
}

export function derivedOutputNames(item: DerivedVariable) {
  if (item.kind === "who_zscore") return WHO_Z_COLUMNS.map((column) => column.name);
  return [item.name];
}

export function codebookForDerived(codebook: CodebookVariable[], derived: DerivedVariable[]) {
  const names = new Set(codebook.map((variable) => variable.name));
  const extra: CodebookVariable[] = [];
  for (const item of derived) {
    if (item.kind === "who_zscore") {
      for (const column of WHO_Z_COLUMNS) {
        if (names.has(column.name)) continue;
        extra.push({
          name: column.name,
          label: column.label,
          type: "numeric",
          role: "Outcome",
          missingValues: [],
        });
        names.add(column.name);
      }
      continue;
    }
    if (names.has(item.name)) continue;
    extra.push(
      item.kind === "cmam_status"
        ? {
            name: item.name,
            label: item.label || item.name,
            type: "categorical",
            role: "Outcome",
            missingValues: [],
            categories: ["MAS", "MAM", "Normal"],
          }
        : item.kind === "formula" && item.resultType === "text"
          ? {
              name: item.name,
              label: item.label || item.name,
              type: "categorical",
              role: "Outcome",
              missingValues: [],
            }
        : {
            name: item.name,
            label: item.label || item.name,
            type: "numeric",
            role: "Outcome",
            missingValues: [],
          },
    );
    names.add(item.name);
  }
  return extra.length ? [...codebook, ...extra] : codebook;
}

export function intervalDays(prev: DataRow, current: DataRow, dateVar: string, fallback: number) {
  const start = orderCell(prev[dateVar]);
  const end = orderCell(current[dateVar]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return fallback;
  const delta = end - start;
  if (delta <= 0) return fallback;
  if (delta > 10_000) return delta / 86_400_000;
  if (Math.abs(start) <= 200 && Math.abs(end) <= 200) return delta * fallback;
  return delta;
}

export function derivedKindLabel(kind: DerivedKind) {
  if (kind === "lag_delta") return tr("Écart vs visite précédente", "Change vs previous visit");
  if (kind === "lag_pct") return tr("Variation % vs visite précédente", "% change vs previous visit");
  if (kind === "first_by_id") return tr("Valeur à l'admission (1re visite)", "Value at admission (first visit)");
  if (kind === "last_by_id") return tr("Valeur à la sortie (dernière visite)", "Value at discharge (last visit)");
  if (kind === "date_diff") return tr("Écart entre deux dates (âge, durée)", "Gap between two dates (age, duration)");
  if (kind === "who_zscore") return tr("Z-scores OMS 2006 (LMS officielles)", "WHO 2006 z-scores (official LMS)");
  if (kind === "gain_kgd") return tr("Gain pondéral (g/kg/jour)", "Weight gain (g/kg/day)");
  if (kind === "cmam_status") return tr("Statut nutritionnel MAS / MAM (OMS, CMAM)", "SAM / MAM nutrition status (WHO, CMAM)");
  if (kind === "formula") return tr("Formule libre", "Free formula");
  return tr("Trancher (catégories d'âge, etc.)", "Cut into classes (age groups, etc.)");
}

export function compareNumbers(left: number, op: CompareOp, right: number) {
  if (op === "eq") return left === right;
  if (op === "neq") return left !== right;
  if (op === "lt") return left < right;
  if (op === "gt") return left > right;
  if (op === "lte") return left <= right;
  return left >= right;
}

export function lastDigit(value: number) {
  return Math.abs(Math.trunc(value)) % 10;
}

export function isBelowLod(value: CellValue | number | string[], threshold: number) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("<") || trimmed.startsWith("≤") || trimmed.startsWith("<=")) return true;
  }
  const n = numericCell(value);
  if (n === null) return false;
  return n < threshold;
}

export function guessPanelVars(codebook: CodebookVariable[]) {
  const idVar =
    codebook.find((variable) => variable.role === "ID" || variable.type === "id")?.name ??
    codebook.find((variable) => /id|uuid|code/i.test(variable.name))?.name ??
    codebook[0]?.name ??
    "";
  const orderVar =
    codebook.find((variable) => variable.type === "date")?.name ??
    codebook.find((variable) => /date|visit|semaine|week|time|ordre/i.test(variable.name))?.name ??
    codebook.find((variable) => variable.type === "numeric")?.name ??
    codebook[0]?.name ??
    "";
  return { idVar, orderVar };
}
