/**
 * Recensement (ADR 0032) : découpage géographique, couverture, export par zone.
 * Fonctions pures, testées dans `census.test.ts`.
 */
import type { Submission } from "@/lib/collect/types";

/** Lignes envoyées par appel à `import_geo_zones`. */
export const ZONES_BATCH = 5_000;
/** Lignes lues au plus dans un fichier de zones. */
export const ZONES_MAX = 200_000;
const CODE_RE = /^[A-Za-z0-9.-]{1,40}$/;

export interface ZoneRow {
  codes: string[];
  names: string[];
  expected?: number;
  lat?: number;
  lng?: number;
}

export interface ParsedZones {
  levels: string[];
  rows: ZoneRow[];
  /** Erreurs, avec le numéro de ligne du fichier (1 = en-tête). */
  errors: string[];
}

function splitLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      out.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  out.push(cell.trim());
  return out;
}

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

const EXPECTED = new Set(["attendus", "menages", "menages_attendus", "expected", "households", "population"]);
const LAT = new Set(["lat", "latitude"]);
const LNG = new Set(["lng", "lon", "long", "longitude"]);

function toNumber(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const number = Number(value.replace(",", "."));
  return Number.isFinite(number) ? number : Number.NaN;
}

/**
 * Lit un fichier CSV de zones. Une colonne « <niveau>_code » par niveau (du plus large au
 * plus fin), suivie ou non d'une colonne « <niveau> » pour le nom ; puis, facultatives,
 * « attendus » (ou « menages »), « lat », « lng ». Exemple :
 * `province_code;province;commune_code;commune;zd_code;zd;menages`.
 */
export function parseZonesCsv(text: string): ParsedZones {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return { levels: [], rows: [], errors: ["Fichier vide."] };
  const delimiter = [";", ",", "\t"].map((char) => [char, lines[0].split(char).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const header = splitLine(lines[0], delimiter).map(normalize);
  const levels: Array<{ name: string; code: number; label?: number }> = [];
  header.forEach((column, index) => {
    if (column.endsWith("_code") && column.length > 5) {
      const base = column.slice(0, -5);
      const label = header.indexOf(base);
      levels.push({ name: base, code: index, ...(label >= 0 ? { label } : {}) });
    }
  });
  const errors: string[] = [];
  if (!levels.length) return { levels: [], rows: [], errors: ["Aucune colonne « niveau_code » (ex. province_code, commune_code)."] };
  if (levels.length > 6) errors.push("Six niveaux au plus.");
  const expectedColumn = header.findIndex((column) => EXPECTED.has(column));
  const latColumn = header.findIndex((column) => LAT.has(column));
  const lngColumn = header.findIndex((column) => LNG.has(column));
  const rows: ZoneRow[] = [];
  const seen = new Set<string>();
  for (let index = 1; index < lines.length && rows.length < ZONES_MAX; index += 1) {
    const cells = splitLine(lines[index], delimiter);
    const codes: string[] = [];
    const names: string[] = [];
    for (const level of levels) {
      const code = cells[level.code] ?? "";
      if (!code) break;
      codes.push(code);
      names.push((level.label !== undefined ? cells[level.label] : "") || code);
    }
    const line = index + 1;
    if (!codes.length) {
      errors.push(`Ligne ${line} : aucun code.`);
      continue;
    }
    const bad = codes.find((code) => !CODE_RE.test(code));
    if (bad) {
      errors.push(`Ligne ${line} : code « ${bad} » invalide (lettres, chiffres, point, tiret ; 40 caractères au plus).`);
      continue;
    }
    const path = codes.join("/");
    if (seen.has(path)) {
      errors.push(`Ligne ${line} : zone ${path} en double.`);
      continue;
    }
    seen.add(path);
    const expected = toNumber(cells[expectedColumn]);
    const lat = toNumber(cells[latColumn]);
    const lng = toNumber(cells[lngColumn]);
    if (expected !== undefined && !(Number.isInteger(expected) && expected >= 0)) errors.push(`Ligne ${line} : nombre attendu invalide.`);
    if (lat !== undefined && !(lat >= -90 && lat <= 90)) errors.push(`Ligne ${line} : latitude invalide.`);
    if (lng !== undefined && !(lng >= -180 && lng <= 180)) errors.push(`Ligne ${line} : longitude invalide.`);
    rows.push({
      codes,
      names,
      ...(expected !== undefined && Number.isInteger(expected) && expected >= 0 ? { expected } : {}),
      ...(lat !== undefined && lat >= -90 && lat <= 90 && lng !== undefined && lng >= -180 && lng <= 180 ? { lat, lng } : {}),
    });
  }
  if (lines.length - 1 > ZONES_MAX) errors.push(`Plus de ${ZONES_MAX} lignes : le reste est ignoré.`);
  const label = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, " ");
  return { levels: levels.slice(0, 6).map((level) => label(level.name)), rows, errors };
}

export interface CoverageItem {
  id: string;
  code: string;
  name: string;
  level: number;
  path: string;
  children: number;
  expected?: number;
  received: number;
  review: number;
  lastReceivedAt?: string;
  lat?: number;
  lng?: number;
}

export interface Coverage {
  levels: string[];
  parent: { id: string; code: string; name: string; level: number; path: string; parentId?: string; label: string } | null;
  items: CoverageItem[];
  total: number;
  unzoned: number;
}

type CoverageRow = {
  levels?: string[] | null;
  parent?: { id: string; code: string; name: string; level: number; path: string; parent_id: string | null; label: string } | null;
  items?: Array<{
    id: string;
    code: string;
    name: string;
    level: number;
    path: string;
    children: number;
    expected: number | null;
    received: number;
    review: number;
    last_received_at: string | null;
    lat: number | null;
    lng: number | null;
  }>;
  total?: number;
  unzoned?: number;
};

/** Réponse de `zone_coverage` → couverture de l'écran. */
export function toCoverage(row: CoverageRow | null): Coverage {
  return {
    levels: row?.levels ?? [],
    parent: row?.parent
      ? {
          id: row.parent.id,
          code: row.parent.code,
          name: row.parent.name,
          level: row.parent.level,
          path: row.parent.path,
          label: row.parent.label,
          ...(row.parent.parent_id ? { parentId: row.parent.parent_id } : {}),
        }
      : null,
    items: (row?.items ?? []).map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      level: item.level,
      path: item.path,
      children: Number(item.children),
      ...(item.expected !== null && item.expected !== undefined ? { expected: Number(item.expected) } : {}),
      received: Number(item.received),
      review: Number(item.review),
      ...(item.last_received_at ? { lastReceivedAt: item.last_received_at } : {}),
      ...(item.lat !== null && item.lng !== null && item.lat !== undefined && item.lng !== undefined ? { lat: item.lat, lng: item.lng } : {}),
    })),
    total: Number(row?.total ?? 0),
    unzoned: Number(row?.unzoned ?? 0),
  };
}

export type CoverageTone = "emerald" | "amber" | "rose" | "none";

/**
 * Couverture d'une zone : reçues / attendues. Vert à 95 % et plus (jusqu'à 110 %), orange
 * entre 50 et 95 % ou au-delà de 110 % (dépassement : doublons ou effectif sous-estimé),
 * rouge en dessous de 50 %.
 */
export function coverageOf(item: { expected?: number; received: number }): { rate?: number; tone: CoverageTone } {
  if (!item.expected) return { tone: "none" };
  const rate = item.received / item.expected;
  if (rate > 1.1) return { rate, tone: "amber" };
  if (rate >= 0.95) return { rate, tone: "emerald" };
  if (rate >= 0.5) return { rate, tone: "amber" };
  return { rate, tone: "rose" };
}

/** Totaux d'une liste de zones (lignes du tableau). */
export function coverageTotals(items: CoverageItem[]): { expected?: number; received: number; review: number } {
  const known = items.filter((item) => item.expected !== undefined);
  return {
    ...(known.length ? { expected: known.reduce((sum, item) => sum + (item.expected ?? 0), 0) } : {}),
    received: items.reduce((sum, item) => sum + item.received, 0),
    review: items.reduce((sum, item) => sum + item.review, 0),
  };
}

/** Une valeur de réponse en texte de cellule (objets : JSON). */
function cell(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(String).join(" ");
  return JSON.stringify(value);
}

export interface ExportTable {
  columns: string[];
  rows: Array<Array<string | null>>;
}

/**
 * Tableau d'export : une colonne par niveau géographique (codes), puis l'identifiant, la
 * personne de terrain, les dates, l'état, et une colonne par question (les positions GPS
 * donnent deux colonnes, _lat et _lng).
 */
export function exportTable(
  submissions: Submission[],
  options: { levels: string[]; questions: Array<{ name: string; type: string }>; enumerators: Record<string, string> },
): ExportTable {
  const levelColumns = options.levels.map((level) => normalize(level) || "niveau");
  const questionColumns = options.questions.flatMap((question) => (question.type === "geopoint" ? [`${question.name}_lat`, `${question.name}_lng`] : [question.name]));
  const columns = [...levelColumns, "zone", "fiche", "enqueteur", "recue_le", "etat", ...questionColumns];
  const rows = submissions.map((submission) => {
    const parts = (submission.zonePath ?? "").split("/");
    return [
      ...levelColumns.map((_, index) => parts[index] || null),
      submission.zonePath ?? null,
      submission.id,
      options.enumerators[submission.enumeratorId] ?? submission.enumeratorId,
      submission.receivedAt,
      submission.status === "review" ? "a_verifier" : "conforme",
      ...options.questions.flatMap((question) => {
        const value = submission.answers[question.name];
        if (question.type === "geopoint") {
          const point = value && typeof value === "object" && !Array.isArray(value) ? (value as { lat?: unknown; lng?: unknown }) : null;
          return [cell(point?.lat), cell(point?.lng)];
        }
        return [cell(value)];
      }),
    ];
  });
  return { columns, rows };
}

/** CSV (séparateur « ; », guillemets si besoin, BOM pour Excel). */
export function toCsv(table: ExportTable): string {
  const quote = (value: string | null) => (value === null ? "" : /[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  return `\uFEFF${[table.columns, ...table.rows].map((row) => row.map(quote).join(";")).join("\r\n")}\r\n`;
}
