/**
 * Reconnaissance des mesures anthropométriques de l'enfant (6–59 mois) et
 * plages plausibles par défaut. Base : standards de croissance OMS 2006,
 * protocoles CMAM / SMART. Les seuils servent au contrôle de qualité (flag),
 * jamais à supprimer une mesure.
 */
import { bilingual } from "@/lib/i18n";

export type AnthroKind = "age" | "sex" | "weight" | "height" | "muac" | "oedema" | "whz" | "haz" | "waz";

export type AnthroUnit = "months" | "days" | "years" | "kg" | "g" | "cm" | "m" | "mm";

export interface AnthroSpec {
  kind: AnthroKind;
  unit?: AnthroUnit;
  /** Plage plausible pour un enfant de 6 à 59 mois (dans l'unité détectée). */
  min?: number;
  max?: number;
  /** Libellé lisible pour le dictionnaire et le nom des règles. */
  label: string;
}

/** Population cible : enfants de 6 à 59 mois. */
export const TARGET_AGE_MONTHS = { min: 6, max: 59 } as const;

/** Seuils CMAM / OMS de la malnutrition aiguë. */
export const CMAM_THRESHOLDS = {
  muacSamMm: 115,
  muacMamMm: 125,
  whzSam: -3,
  whzMam: -2,
} as const;

const PLAUSIBLE: Record<string, { min: number; max: number }> = {
  "age:months": TARGET_AGE_MONTHS,
  "age:days": { min: 183, max: 1826 },
  "age:years": { min: 0.5, max: 4.99 },
  "weight:kg": { min: 3, max: 30 },
  "weight:g": { min: 3000, max: 30000 },
  "height:cm": { min: 45, max: 125 },
  "height:m": { min: 0.45, max: 1.25 },
  "muac:mm": { min: 70, max: 230 },
  "muac:cm": { min: 7, max: 23 },
  // Limites de plausibilité OMS (flags SMART / igrowup).
  "whz:": { min: -5, max: 5 },
  "haz:": { min: -6, max: 6 },
  "waz:": { min: -6, max: 5 },
};

const UNIT_LABEL_FR: Record<AnthroUnit, string> = {
  months: "mois",
  days: "jours",
  years: "ans",
  kg: "kg",
  g: "g",
  cm: "cm",
  m: "m",
  mm: "mm",
};
const UNIT_LABEL = bilingual(UNIT_LABEL_FR, {
  months: "months",
  days: "days",
  years: "years",
  kg: "kg",
  g: "g",
  cm: "cm",
  m: "m",
  mm: "mm",
});

const KIND_LABEL_FR: Record<AnthroKind, string> = {
  age: "Âge",
  sex: "Sexe",
  weight: "Poids",
  height: "Taille / longueur",
  muac: "PB / MUAC",
  oedema: "Œdèmes bilatéraux",
  whz: "WHZ (poids-taille)",
  haz: "HAZ (taille-âge)",
  waz: "WAZ (poids-âge)",
};
const KIND_LABEL = bilingual(KIND_LABEL_FR, {
  age: "Age",
  sex: "Sex",
  weight: "Weight",
  height: "Height / length",
  muac: "MUAC",
  oedema: "Bilateral oedema",
  whz: "WHZ (weight-for-height)",
  haz: "HAZ (height-for-age)",
  waz: "WAZ (weight-for-age)",
});

/** Mots qui disqualifient une colonne (taille du ménage, type de mesure, date…). */
const EXCLUDE = new Set([
  "menage",
  "household",
  "hh",
  "famille",
  "family",
  "type",
  "typemesure",
  "unit",
  "unite",
  "date",
  "flag",
  "cat",
  "categorie",
  "statut",
  "status",
  "mere",
  "mother",
  "maman",
  "pere",
  "father",
  "enqueteur",
  "interviewer",
  "position",
  "debout",
  "couche",
]);

function fold(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae");
}

function nameTokens(name: string) {
  return fold(name).split(/[^a-z0-9]+/).filter(Boolean);
}

function has(tokens: string[], exact: string[], prefixes: string[] = []) {
  return tokens.some(
    (token) => exact.includes(token) || prefixes.some((prefix) => token.startsWith(prefix)),
  );
}

/** Nature anthropométrique d'une colonne d'après son seul nom (sans l'unité). */
export function anthroKindFromName(name: string): AnthroKind | null {
  const tokens = nameTokens(name);
  if (!tokens.length || tokens.some((token) => EXCLUDE.has(token))) return null;
  const folded = fold(name);
  if (has(tokens, ["whz", "whz06", "wfhz", "zwfl", "zwfh"])) return "whz";
  if (has(tokens, ["haz", "haz06", "hfaz", "zlen"])) return "haz";
  if (has(tokens, ["waz", "waz06", "wfaz", "zwei"])) return "waz";
  if (has(tokens, ["muac", "pb", "mua", "brachial"], ["muac", "brachial"]) || /perimetre_?brachial/.test(folded)) {
    return "muac";
  }
  if (has(tokens, ["oedema", "oedeme", "oedemes", "edema", "edeme", "odeme"], ["oedem", "edem"])) return "oedema";
  if (has(tokens, ["poids", "weight", "wt", "pds", "masse"], ["weight", "poids"])) return "weight";
  if (has(tokens, ["taille", "height", "length", "longueur", "lenhei", "ht", "stature"], ["height", "taille", "length"])) {
    return "height";
  }
  if (has(tokens, ["age", "agemons", "agemois", "agedays", "agejours", "agem", "aged", "ageenmois", "age_mois"])) {
    return "age";
  }
  if (has(tokens, ["sex", "sexe", "gender", "genre", "sexid"])) return "sex";
  return null;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function guessUnit(kind: AnthroKind, name: string, values: number[]): AnthroUnit | undefined {
  const folded = fold(name);
  const m = median(values.filter((value) => value >= 0));
  if (kind === "age") {
    if (/day|jour|agedays|aged\b/.test(folded)) return "days";
    if (/month|mois|mons|agem\b/.test(folded)) return "months";
    if (/year|annee|ans\b|agey/.test(folded)) return "years";
    if (m === null) return "months";
    if (m <= 5) return "years";
    if (m <= 72) return "months";
    if (m <= 2200) return "days";
    return undefined;
  }
  if (kind === "weight") {
    if (/(^|[^a-z])(g|gr|grammes?|grams?)([^a-z]|$)/.test(folded)) return "g";
    if (m === null) return "kg";
    return m >= 1000 ? "g" : m <= 60 ? "kg" : undefined;
  }
  if (kind === "height") {
    if (m === null) return "cm";
    return m <= 2 ? "m" : m <= 200 ? "cm" : undefined;
  }
  if (kind === "muac") {
    if (/(^|[^a-z])mm([^a-z]|$)/.test(folded)) return "mm";
    if (/(^|[^a-z])cm([^a-z]|$)/.test(folded)) return "cm";
    if (m === null) return "mm";
    return m > 40 ? "mm" : "cm";
  }
  return undefined;
}

/**
 * Spécification anthropométrique d'une colonne : nature, unité et plage plausible
 * pour les 6–59 mois. `values` : valeurs numériques observées (échantillon suffit).
 */
export function detectAnthro(name: string, values: number[] = []): AnthroSpec | null {
  const kind = anthroKindFromName(name);
  if (!kind) return null;
  const unit = guessUnit(kind, name, values);
  let bounds: { min: number; max: number } | undefined = PLAUSIBLE[`${kind}:${unit ?? ""}`];
  // Colonne d'une autre population (âge d'adultes en années…) : pas de plage enfant.
  if (bounds && values.length >= 5) {
    const range = bounds;
    const inside = values.filter((value) => value >= range.min && value <= range.max).length;
    if (inside / values.length < 0.5) bounds = undefined;
  }
  const unitLabel = unit ? ` (${UNIT_LABEL[unit]})` : "";
  return {
    kind,
    unit,
    min: bounds?.min,
    max: bounds?.max,
    label: `${KIND_LABEL[kind]}${unitLabel}`,
  };
}

/** Plage plausible 6–59 mois d'une mesure dans une unité donnée. */
export function plausibleRange(kind: AnthroKind, unit?: AnthroUnit) {
  return PLAUSIBLE[`${kind}:${unit ?? ""}`];
}

/** Un code « manquant » (99, 88…) dans la plage plausible est une vraie mesure : à garder. */
export function isPlausibleMeasure(spec: AnthroSpec | null, value: number) {
  if (!spec || spec.min === undefined || spec.max === undefined) return false;
  return value >= spec.min && value <= spec.max;
}

export function anthroUnitLabel(unit: AnthroUnit | undefined) {
  return unit ? UNIT_LABEL[unit] : "";
}

/** Valeurs d'œdème « présent », en minuscules sans accents (comparées après normalisation). */
export const OEDEMA_YES_VALUES = ["1", "oui", "yes", "y", "o", "true", "+", "++", "+++", "present", "presente"];

function oedemaPresent(value: unknown) {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const folded = fold(value.trim());
    return OEDEMA_YES_VALUES.includes(folded);
  }
  return false;
}

export type NutritionStatus = "MAS" | "MAM" | "Normal";

/**
 * Statut de malnutrition aiguë (OMS / CMAM, 6–59 mois) :
 * MAS si PB < 115 mm, WHZ < −3 ou œdèmes bilatéraux ; MAM si PB 115–124 mm ou
 * WHZ ∈ [−3 ; −2[ ; sinon Normal. Mesures hors plage plausible ignorées.
 * `null` si ni PB, ni WHZ, ni œdèmes ne sont renseignés.
 */
export function classifyAcuteMalnutrition(input: {
  muac?: number | null;
  muacUnit?: "mm" | "cm";
  whz?: number | null;
  oedema?: unknown;
}): NutritionStatus | null {
  const factor = input.muacUnit === "cm" ? 10 : 1;
  const rawMuac = input.muac ?? null;
  const muacMm = rawMuac === null || !Number.isFinite(rawMuac) ? null : rawMuac * factor;
  const muacBounds = PLAUSIBLE["muac:mm"];
  const muac = muacMm !== null && muacMm >= muacBounds.min && muacMm <= muacBounds.max ? muacMm : null;
  const whzBounds = PLAUSIBLE["whz:"];
  const rawWhz = input.whz ?? null;
  const whz =
    rawWhz !== null && Number.isFinite(rawWhz) && rawWhz >= whzBounds.min && rawWhz <= whzBounds.max
      ? rawWhz
      : null;
  const oedemaKnown = input.oedema !== null && input.oedema !== undefined && input.oedema !== "";
  if (oedemaKnown && oedemaPresent(input.oedema)) return "MAS";
  if ((muac !== null && muac < CMAM_THRESHOLDS.muacSamMm) || (whz !== null && whz < CMAM_THRESHOLDS.whzSam)) {
    return "MAS";
  }
  if ((muac !== null && muac < CMAM_THRESHOLDS.muacMamMm) || (whz !== null && whz < CMAM_THRESHOLDS.whzMam)) {
    return "MAM";
  }
  if (muac !== null || whz !== null) return "Normal";
  return null;
}

