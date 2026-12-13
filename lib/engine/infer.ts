import {
  TAG_FALSE,
  TAG_NUM,
  TAG_STR,
  TAG_TRUE,
  tableFromRows,
  type ColumnarTable,
  type TableColumn,
} from "@/lib/engine/table";
import { detectAnthro, isPlausibleMeasure, type AnthroSpec } from "@/lib/engine/anthropometry";
import type { CodebookVariable, DataRow, VariableRole, VariableType } from "@/types";

/**
 * Indices de rôle par mots entiers du nom de variable (`subject_id` → [subject, id]).
 * L'ancienne recherche par sous-chaîne classait `valid`, `width`, `paid` en identifiants
 * et `village`, `image`, `average` en démographie.
 * Un indice de ≥ 5 lettres accepte aussi un préfixe (`consent` → `consentement`).
 */
const ROLE_HINTS: Array<[string[], VariableRole]> = [
  [["id", "uuid", "guid", "subject", "participant", "matricule", "identifiant"], "ID"],
  [["age", "agemons", "agedays", "sex", "sexe", "gender", "genre", "country", "pays", "education"], "Demographic"],
  [["income", "revenu", "wealth", "salary", "salaire"], "Economic"],
  [["school", "scolarite", "scolarisation"], "Socioeconomic"],
  [["score", "outcome", "satisfaction", "result", "resultat"], "Outcome"],
  [["treat", "treatment", "traitement", "bras", "arm", "group", "groupe", "intervention"], "Experimental"],
  [["consent", "consentement", "ethics", "ethique"], "Ethics"],
];
const ID_TOKENS = new Set(["id", "uuid", "guid"]);

/** Codes « manquant » usuels — validés ensuite par la distribution de la colonne. */
const SENTINEL_CANDIDATES = [-99, -999, -9999, -88, -77, 99, 999, 9999, 88, 77];
const TEXT_SENTINELS = new Set(["N/A", "n/a", "#N/A", "Unknown", "unknown", "NaN"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const UNIQUE_CAP = 5000;

function tokens(name: string) {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function matchesHint(nameTokens: string[], hints: string[]) {
  return nameTokens.some((token) =>
    hints.some((hint) => token === hint || (hint.length >= 5 && token.startsWith(hint))),
  );
}

export function looksLikeIdName(name: string) {
  const parts = tokens(name);
  return parts.some((part) => ID_TOKENS.has(part)) || /^(code_sujet|code_unique)/.test(name);
}

interface ColumnProfile {
  count: number;
  numeric: number;
  bools: number;
  dates: number;
  unique: Map<string, number>;
  uniqueOverflow: boolean;
  numbers: number[];
  texts: Set<string>;
}

function profile(column: TableColumn): ColumnProfile {
  const result: ColumnProfile = {
    count: 0,
    numeric: 0,
    bools: 0,
    dates: 0,
    unique: new Map(),
    uniqueOverflow: false,
    numbers: [],
    texts: new Set(),
  };
  const { tags, nums, codes, dict } = column;
  for (let i = 0; i < tags.length; i += 1) {
    const tag = tags[i];
    if (tag === 0) continue;
    result.count += 1;
    let key: string;
    if (tag === TAG_NUM) {
      const value = nums![i];
      result.numeric += 1;
      result.numbers.push(value);
      key = String(value);
    } else if (tag === TAG_STR) {
      key = dict[codes![i]];
      if (ISO_DATE.test(key)) result.dates += 1;
      if (/^-?\d+(\.\d+)?$/.test(key)) result.numeric += 1;
      if (TEXT_SENTINELS.has(key)) result.texts.add(key);
    } else {
      result.bools += 1;
      key = tag === TAG_TRUE ? "true" : tag === TAG_FALSE ? "false" : "";
    }
    if (result.unique.size < UNIQUE_CAP || result.unique.has(key)) {
      result.unique.set(key, (result.unique.get(key) ?? 0) + 1);
    } else {
      result.uniqueOverflow = true;
    }
  }
  return result;
}

const MEASURE_KINDS = new Set(["age", "weight", "height", "muac", "whz", "haz", "waz"]);

function inferType(name: string, stats: ColumnProfile, anthro: AnthroSpec | null): VariableType {
  if (!stats.count) return "text";
  const uniqueSize = stats.uniqueOverflow ? Number.POSITIVE_INFINITY : stats.unique.size;
  if (looksLikeIdName(name)) return "id";
  if (stats.bools === stats.count) return "binary";
  const numericShare = stats.numeric / stats.count;
  if (uniqueSize <= 2 && (numericShare > 0.8 || stats.bools > 0)) return "binary";
  if (stats.dates === stats.count) return "date";
  if (numericShare > 0.85) {
    // Une mesure (âge en mois, poids, PB…) reste numérique même avec peu de valeurs distinctes.
    if (anthro && MEASURE_KINDS.has(anthro.kind)) return "numeric";
    return uniqueSize <= 12 && uniqueSize / stats.count < 0.3 ? "categorical" : "numeric";
  }
  if (uniqueSize <= 12) return "categorical";
  return "text";
}

function inferRole(name: string, type: VariableType, anthro: AnthroSpec | null): VariableRole {
  if (anthro && anthro.kind !== "age" && anthro.kind !== "sex") return "Anthropometry";
  if (anthro) return "Demographic";
  const parts = tokens(name);
  for (const [hints, role] of ROLE_HINTS) {
    if (matchesHint(parts, hints)) return role;
  }
  if (type === "id") return "ID";
  return "Other";
}

function quantileSorted(sorted: Float64Array, q: number) {
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const next = sorted[base + 1];
  return next === undefined ? sorted[base] : sorted[base] + (pos - base) * (next - sorted[base]);
}

/**
 * Un code candidat (99, -99…) n'est retenu comme « manquant » que s'il est
 * statistiquement étranger aux autres valeurs : négatif alors que tout est ≥ 0,
 * ou hors des barrières extrêmes de Tukey (Q1 − 3·IQR, Q3 + 3·IQR).
 * Sans cela, un âge de 99 ans ou un score de 88 étaient effacés en silence.
 */
function inferNumericSentinels(numbers: number[], anthro: AnthroSpec | null = null): number[] {
  if (numbers.length < 8) return [];
  const present = new Set<number>();
  for (const value of numbers) {
    // Un PB de 99 mm ou une taille de 88 cm sont de vraies mesures (souvent des enfants MAS).
    if (SENTINEL_CANDIDATES.includes(value) && !isPlausibleMeasure(anthro, value)) present.add(value);
  }
  if (!present.size) return [];
  // Mesure de l'enfant à plage connue : un code usuel (99, 999…) hors de la plage
  // plausible 6–59 mois n'est pas une mesure (âge de 99 mois, PB de 999 mm).
  if (anthro && anthro.min !== undefined && anthro.max !== undefined) {
    return [...present].sort((a, b) => a - b);
  }
  const others = Float64Array.from(numbers.filter((value) => !present.has(value))).sort();
  if (others.length < 5) return [];
  const q1 = quantileSorted(others, 0.25);
  const q3 = quantileSorted(others, 0.75);
  const iqr = q3 - q1;
  const low = q1 - 3 * iqr;
  const high = q3 + 3 * iqr;
  const allNonNegative = others[0] >= 0;
  return [...present]
    .filter((value) => (value < 0 && allNonNegative) || value < low || value > high)
    .sort((a, b) => a - b);
}

function topCategories(stats: ColumnProfile, limit = 20) {
  return [...stats.unique.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label]) => label);
}

/** Valeurs numériques de la colonne (nombres, ou textes numériques d'un CSV mal typé). */
function numericValues(stats: ColumnProfile) {
  if (stats.numbers.length) return stats.numbers;
  const values: number[] = [];
  for (const key of stats.unique.keys()) {
    const n = Number(key.replace(",", "."));
    if (key.trim() !== "" && Number.isFinite(n)) values.push(n);
  }
  return values;
}

/**
 * Libellé lisible tiré du nom de colonne : « poids_kg » → « Poids Kg ».
 * Seule la première lettre de chaque mot passe en majuscule, lettres accentuées
 * comprises (`\b\w` voyait « é » comme une coupure : « GéNéRales »).
 */
export function labelFor(name: string) {
  return name
    .replace(/_/g, " ")
    .replace(/(^|\s)(\p{L})/gu, (_match, space: string, letter: string) => space + letter.toUpperCase());
}

export interface InferOptions {
  /**
   * Plages plausibles enfant 6–59 mois sur les mesures reconnues (défaut : oui).
   * Désactivé quand le projet n'est pas une étude de malnutrition infantile.
   */
  childRanges?: boolean;
}

export function inferCodebookFromTable(table: ColumnarTable, options: InferOptions = {}): CodebookVariable[] {
  const childRanges = options.childRanges ?? true;
  return table.names.map((name) => {
    const stats = profile(table.columns[name]);
    const detected = detectAnthro(name, numericValues(stats));
    const anthro = detected && !childRanges ? { ...detected, min: undefined, max: undefined } : detected;
    const type = inferType(name, stats, anthro);
    const sentinels: Array<string | number> = [
      ...(type === "numeric" || type === "categorical" ? inferNumericSentinels(stats.numbers, anthro) : []),
      ...stats.texts,
    ];
    const numeric = type === "numeric";
    return {
      name,
      label: anthro ? anthro.label : labelFor(name),
      type,
      role: inferRole(name, type, anthro),
      // Plages plausibles 6–59 mois : deviennent des règles « hors plage » par défaut.
      min: numeric ? (anthro?.min ?? null) : undefined,
      max: numeric ? (anthro?.max ?? null) : undefined,
      missingValues: sentinels,
      categories:
        type === "categorical" || type === "binary"
          ? topCategories(stats).filter((label) => !sentinels.map(String).includes(label))
          : undefined,
    };
  });
}

export function inferCodebook(rows: DataRow[]): CodebookVariable[] {
  if (!rows.length) return [];
  return inferCodebookFromTable(tableFromRows(rows));
}
