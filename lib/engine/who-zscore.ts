import { copyRow } from "@/lib/engine/row";
import type { CellValue, DataRow } from "@/types";
import { numericCell } from "@/lib/engine/panel";
import wfaJson from "@/lib/engine/who-lms/day_wfa.json";
import lhfaJson from "@/lib/engine/who-lms/day_lhfa.json";
import bmiJson from "@/lib/engine/who-lms/day_bmi.json";
import wflJson from "@/lib/engine/who-lms/day_wfl.json";
import wfhJson from "@/lib/engine/who-lms/day_wfh.json";
import acfaJson from "@/lib/engine/who-lms/day_acfa.json";

type LmsRow = { L: number; M: number; S: number; loh: string | null };
type LmsTable = {
  i: number[];
  l: number[];
  m: number[];
  s: number[];
  loh?: string[];
};
type SexTables = { M: LmsTable; F: LmsTable };

const DAYS_PER_MONTH = 365.25 / 12;
const MEASURE_CORRECTION = 0.7;
/** Indices fondés sur l'âge (HAZ, WAZ, IMC, PB) : moins de 60 mois, comme l'OMS (anthro). */
const MAX_AGE_DAYS = 1826;
/** Poids-taille : l'OMS (anthro) le calcule jusqu'à 1856 jours (61 mois). */
const MAX_WHZ_AGE_DAYS = 1856;

/**
 * Méthode de calcul :
 * - « who » : anthro de l'OMS (défaut). Taille-âge, poids-âge, IMC et PB-âge jusqu'à 1826 jours.
 * - « zscore06 » : la commande Stata zscore06 (Leroy). Taille-âge, poids-âge et IMC jusqu'à
 *   1856 jours (61 mois) : au-delà du jour 1826, les coefficients LMS sont prolongés en ligne
 *   droite (pente des 30 derniers jours). Vérifié sur 30 cas réels de 60 à 61 mois : écart ≤ 0,01.
 *   zscore06 écrit 99 quand il ne peut pas calculer ; ici la valeur reste vide (pas de faux 99
 *   dans les moyennes ni les prévalences).
 */
export type ZscoreMethod = "who" | "zscore06";
const EXTRAPOLATION_SPAN = 30;

const wfa = wfaJson as SexTables;
const lhfa = lhfaJson as SexTables;
const bmi = bmiJson as SexTables;
const wfl = wflJson as SexTables;
const wfh = wfhJson as SexTables;
const acfa = acfaJson as SexTables;

const maps = new WeakMap<LmsTable, Map<number, LmsRow>>();

function asTable(table: LmsTable) {
  let cached = maps.get(table);
  if (!cached) {
    cached = new Map();
    for (let i = 0; i < table.i.length; i += 1) {
      const raw = Number(table.i[i]);
      const row: LmsRow = {
        L: table.l[i],
        M: table.m[i],
        S: table.s[i],
        loh: table.loh?.[i] ?? null,
      };
      cached.set(raw, row);
      cached.set(Math.round(raw * 10) / 10, row);
    }
    maps.set(table, cached);
  }
  return cached;
}

function lookupAge(table: LmsTable, days: number, method: ZscoreMethod = "who") {
  const day = Math.round(days);
  const last = table.i.length - 1;
  const lastDay = Number(table.i[last]);
  if (method === "zscore06" && day > lastDay && day <= MAX_WHZ_AGE_DAYS) {
    const from = last - EXTRAPOLATION_SPAN;
    const step = day - lastDay;
    const extend = (values: number[]) => values[last] + ((values[last] - values[from]) / EXTRAPOLATION_SPAN) * step;
    return { L: extend(table.l), M: extend(table.m), S: extend(table.s), loh: table.loh?.[last] ?? null };
  }
  return asTable(table).get(day) ?? null;
}

function lookupCm(table: LmsTable, cm: number) {
  return asTable(table).get(Math.round(cm * 10) / 10) ?? null;
}

export function lmsZ(value: number, L: number, M: number, S: number) {
  if (!(value > 0) || !(M > 0) || !Number.isFinite(L) || !Number.isFinite(S)) return null;
  let z =
    Math.abs(L) < 1e-10 ? Math.log(value / M) / S : (Math.pow(value / M, L) - 1) / (L * S);
  if (!Number.isFinite(z)) return null;
  if (z > 3) {
    const sd3 = M * Math.pow(1 + L * S * 3, 1 / L);
    const sd2 = M * Math.pow(1 + L * S * 2, 1 / L);
    if (sd3 !== sd2) z = 3 + (value - sd3) / (sd3 - sd2);
  } else if (z < -3) {
    const t3 = 1 + L * S * -3;
    const t2 = 1 + L * S * -2;
    const sd3 = M * Math.pow(t3 > 1e-9 ? t3 : 1e-9, 1 / L);
    const sd2 = M * Math.pow(t2 > 1e-9 ? t2 : 1e-9, 1 / L);
    if (sd2 !== sd3) z = -3 + (value - sd3) / (sd2 - sd3);
  }
  return Number.isFinite(z) ? Number(z.toFixed(2)) : null;
}

/** Position de mesure : H (debout, taille) ou L (couché, longueur), formulaires FR/EN. */
export function normMeasure(value: CellValue | number | string[] | undefined): "H" | "L" | null {
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!text) return null;
  if (/couch|allong|length|lying|recumb/.test(text)) return "L";
  if (/debout|standing|height|stand/.test(text)) return "H";
  if (text.startsWith("h")) return "H";
  if (text.startsWith("l")) return "L";
  return null;
}

export function normSex(value: CellValue | number | string[]): "M" | "F" | null {
  if (value === 1 || value === "1" || value === true) return "M";
  if (value === 2 || value === "2") return "F";
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (["m", "male", "garcon", "boy", "h", "homme", "masculin", "masc"].includes(text)) return "M";
  if (["f", "female", "fille", "girl", "femme", "feminin"].includes(text)) return "F";
  return null;
}

function ageInDays(value: CellValue | number | string[], unit: "days" | "months" | "years") {
  const n = numericCell(value);
  if (n === null || n < 0) return null;
  if (unit === "days") return Math.round(n);
  if (unit === "months") return Math.round(n * DAYS_PER_MONTH);
  return Math.round(n * 365.25);
}

function heightCm(value: CellValue | number | string[]) {
  const n = numericCell(value);
  if (n === null || n <= 0) return null;
  return n > 140 ? n / 10 : n;
}

export function computeWhoZscores(input: {
  sex: CellValue | number | string[];
  age: CellValue | number | string[];
  ageUnit: "days" | "months" | "years";
  weight?: CellValue | number | string[];
  height?: CellValue | number | string[];
  muac?: CellValue | number | string[];
  measure?: CellValue | number | string[];
  oedema?: CellValue | number | string[];
  method?: ZscoreMethod;
}) {
  const method = input.method ?? "who";
  const sex = normSex(input.sex);
  const days = ageInDays(input.age, input.ageUnit);
  const weight = numericCell(input.weight ?? null);
  const height = heightCm(input.height ?? null);
  let muac = numericCell(input.muac ?? null);
  if (muac !== null && muac > 50) muac = muac / 10;
  const oedemaOn = ["1", "true", "yes", "oui"].includes(String(input.oedema ?? "").toLowerCase());
  const result: Record<"haz" | "waz" | "whz" | "bmiz" | "acaz", number | null> = {
    haz: null,
    waz: null,
    whz: null,
    bmiz: null,
    acaz: null,
  };
  if (!sex || days === null || days > MAX_WHZ_AGE_DAYS) return result;
  // zscore06 : taille-âge, poids-âge et IMC jusqu'à 61 mois ; PB-âge reste < 60 mois.
  const ageIndices = days <= (method === "zscore06" ? MAX_WHZ_AGE_DAYS : MAX_AGE_DAYS);

  const measure = normMeasure(input.measure) ?? (days < 731 ? "L" : "H");

  if (height !== null && ageIndices) {
    const row = lookupAge(lhfa[sex], days, method);
    if (row) {
      const expected = row.loh === "H" || row.loh === "L" ? row.loh : days < 731 ? "L" : "H";
      let adjusted = height;
      if (expected === "L" && measure === "H") adjusted = height + MEASURE_CORRECTION;
      if (expected === "H" && measure === "L") adjusted = height - MEASURE_CORRECTION;
      result.haz = lmsZ(adjusted, row.L, row.M, row.S);
      if (weight !== null && weight > 0) {
        const bmiRow = lookupAge(bmi[sex], days, method);
        const bmiVal = weight / Math.pow(adjusted / 100, 2);
        if (bmiRow) result.bmiz = lmsZ(bmiVal, bmiRow.L, bmiRow.M, bmiRow.S);
      }
    }
  }

  if (weight !== null && weight > 0 && !oedemaOn) {
    const wfaRow = ageIndices ? lookupAge(wfa[sex], days, method) : null;
    if (wfaRow) result.waz = lmsZ(weight, wfaRow.L, wfaRow.M, wfaRow.S);
    if (height !== null) {
      // OMS 2006 (igrowup, zscore06) : avant 24 mois on lit la table poids-longueur, après la
      // table poids-taille, avec la mesure ramenée à la bonne position (± 0,7 cm) —
      // un enfant de 30 mois mesuré couché : taille = longueur − 0,7 cm.
      const young = days < 731;
      let lenhei = height;
      if (young && measure === "H") lenhei = height + MEASURE_CORRECTION;
      if (!young && measure === "L") lenhei = height - MEASURE_CORRECTION;
      // Hors de la table (longueur 45–110 cm, taille 65–120 cm) : pas de z-score, comme l'OMS.
      const row = lookupCm(young ? wfl[sex] : wfh[sex], lenhei);
      if (row) result.whz = lmsZ(weight, row.L, row.M, row.S);
    }
  }

  if (muac !== null && muac > 0 && days >= 91 && days <= MAX_AGE_DAYS) {
    const row = lookupAge(acfa[sex], days);
    if (row) result.acaz = lmsZ(muac, row.L, row.M, row.S);
  }

  return result;
}

export function applyWhoZscores(
  rows: DataRow[],
  spec: {
    sexVar: string;
    ageVar: string;
    ageUnit: "days" | "months" | "years";
    weightVar?: string;
    heightVar?: string;
    muacVar?: string;
    measureVar?: string;
    oedemaVar?: string;
    method?: ZscoreMethod;
  },
) {
  return rows.map((row) => {
    const z = computeWhoZscores({
      sex: row[spec.sexVar],
      age: row[spec.ageVar],
      ageUnit: spec.ageUnit,
      weight: spec.weightVar ? row[spec.weightVar] : null,
      height: spec.heightVar ? row[spec.heightVar] : null,
      muac: spec.muacVar ? row[spec.muacVar] : null,
      measure: spec.measureVar ? row[spec.measureVar] : null,
      oedema: spec.oedemaVar ? row[spec.oedemaVar] : null,
      method: spec.method,
    });
    const next = copyRow(row);
    next.haz = z.haz;
    next.waz = z.waz;
    next.whz = z.whz;
    next.bmiz = z.bmiz;
    next.acaz = z.acaz;
    return next;
  });
}
