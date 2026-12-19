/**
 * Graphiques du rapport : variables utilisables, contrôles (« garde-fous ») et calculs.
 *
 * Tout est pur (aucun DOM) : le même calcul sert à l'écran, à Word / PowerPoint / PDF / HTML
 * (tableau + phrases) et aux tests. Un graphique ne se dessine jamais sur une variable
 * inadaptée : identifiant, texte libre, type incompatible, variable absente ou effectif trop faible
 * donnent une erreur lisible au lieu d'un graphique trompeur.
 */
import { getColumn, cellOf } from "@/lib/engine/table";
import { formatNumber, tr } from "@/lib/i18n";
import type { CellValue, CodebookVariable, Project, ReportBlock, ReportBlockKind } from "@/types";

export type ChartIssue = { level: "error" | "warning" | "info"; text: string };
export type ChartTable = { headers: string[]; rows: string[][] };
export type SlotType = "numeric" | "factor" | "date" | "event";
export type SlotKey = "variable" | "variable2" | "variable3";
export type SlotSpec = { key: SlotKey; type: SlotType; label: string; optional?: boolean };

/** Les blocs rangés dans le menu « Graphiques ». */
export const CHART_KINDS = [
  "completeness",
  "histogram",
  "frequencies",
  "crosstab",
  "stacked",
  "boxplot",
  "means",
  "scatter",
  "timeline",
  "pyramid",
  "map",
  "correlation",
  "zscore",
  "survival",
] as const satisfies readonly ReportBlockKind[];

/** Graphiques calculés ici (les quatre premiers gardent leur moteur historique). */
export const ADVANCED_KINDS = [
  "boxplot",
  "scatter",
  "timeline",
  "stacked",
  "pyramid",
  "means",
  "map",
  "zscore",
  "survival",
  "correlation",
] as const satisfies readonly ReportBlockKind[];
export type AdvancedKind = (typeof ADVANCED_KINDS)[number];

export function isChartKind(kind: ReportBlockKind) {
  return (CHART_KINDS as readonly string[]).includes(kind);
}

export function isAdvancedKind(kind: ReportBlockKind): kind is AdvancedKind {
  return (ADVANCED_KINDS as readonly string[]).includes(kind);
}

/** Groupes ou parts au-delà desquels on regroupe le reste dans « Autres ». */
export const MAX_GROUPS = 12;
export const MAX_PARTS = 8;
/** Nuage et carte : 3 couleurs au plus (au-delà, deux groupes se confondent pour un daltonien). */
export const MAX_COLOR_GROUPS = 3;
export const MAX_CORRELATION_VARS = 12;
/** Points dessinés au plus (les calculs portent toujours sur toutes les lignes). */
export const MAX_POINTS = 3000;
const MAX_PERIODS = 400;

const fmt = (value: number, digits = 1) => formatNumber(value, { maximumFractionDigits: digits });

// ---------------------------------------------------------------------------
// Emplacements de variables
// ---------------------------------------------------------------------------

export function chartSlots(kind: ReportBlockKind): SlotSpec[] {
  switch (kind) {
    case "histogram":
      return [{ key: "variable", type: "numeric", label: tr("Mesure", "Measurement") }];
    case "frequencies":
      return [{ key: "variable", type: "factor", label: tr("Variable", "Variable") }];
    case "crosstab":
      return [
        { key: "variable", type: "factor", label: tr("Lignes", "Rows") },
        { key: "variable2", type: "factor", label: tr("Colonnes", "Columns") },
      ];
    case "stacked":
      return [
        { key: "variable", type: "factor", label: tr("Une barre par", "One bar per") },
        { key: "variable2", type: "factor", label: tr("Parts de", "Shares of") },
      ];
    case "boxplot":
      return [
        { key: "variable", type: "numeric", label: tr("Mesure", "Measurement") },
        { key: "variable2", type: "factor", label: tr("Groupes", "Groups"), optional: true },
      ];
    case "means":
      return [
        { key: "variable", type: "numeric", label: tr("Mesure", "Measurement") },
        { key: "variable2", type: "factor", label: tr("Groupes", "Groups") },
      ];
    case "scatter":
      return [
        { key: "variable", type: "numeric", label: tr("Axe horizontal (X)", "Horizontal axis (X)") },
        { key: "variable2", type: "numeric", label: tr("Axe vertical (Y)", "Vertical axis (Y)") },
        { key: "variable3", type: "factor", label: tr("Couleur", "Colour"), optional: true },
      ];
    case "timeline":
      return [
        { key: "variable", type: "date", label: tr("Date", "Date") },
        { key: "variable2", type: "numeric", label: tr("Moyenne de", "Mean of"), optional: true },
      ];
    case "pyramid":
      return [
        { key: "variable", type: "numeric", label: tr("Âge", "Age") },
        { key: "variable2", type: "factor", label: tr("Sexe (2 modalités)", "Sex (2 categories)") },
      ];
    case "map":
      return [
        { key: "variable", type: "numeric", label: tr("Latitude", "Latitude") },
        { key: "variable2", type: "numeric", label: tr("Longitude", "Longitude") },
        { key: "variable3", type: "factor", label: tr("Couleur", "Colour"), optional: true },
      ];
    case "zscore":
      return [{ key: "variable", type: "numeric", label: tr("Z-score", "Z-score") }];
    case "survival":
      return [
        { key: "variable", type: "numeric", label: tr("Durée de suivi", "Follow-up time") },
        { key: "variable2", type: "event", label: tr("Événement (1 = survenu, 0 = censuré)", "Event (1 = occurred, 0 = censored)") },
        { key: "variable3", type: "factor", label: tr("Groupes", "Groups"), optional: true },
      ];
    default:
      return [];
  }
}

/** Graphiques qui prennent une liste de variables (cases à cocher). */
export function listSlot(kind: ReportBlockKind): { type: "any" | "numeric"; min: number; max: number } | null {
  if (kind === "completeness") return { type: "any", min: 0, max: Infinity };
  if (kind === "correlation") return { type: "numeric", min: 2, max: MAX_CORRELATION_VARS };
  return null;
}

function usable(variable: CodebookVariable) {
  return variable.role !== "ID" && variable.type !== "id";
}

/** Variables proposées pour un emplacement : jamais d'identifiant ni de texte libre. */
export function slotOptions(project: Project, type: SlotType | "any"): CodebookVariable[] {
  return project.codebook.filter((variable) => {
    if (type === "any") return true;
    if (!usable(variable)) return false;
    if (type === "numeric") return variable.type === "numeric";
    if (type === "factor") return variable.type === "categorical" || variable.type === "binary";
    if (type === "date") return variable.type === "date";
    return variable.type === "binary" || variable.type === "categorical" || variable.type === "numeric";
  });
}

function typeName(type: SlotType) {
  return {
    numeric: tr("numérique", "numeric"),
    factor: tr("catégorielle", "categorical"),
    date: tr("de type date", "of date type"),
    event: tr("oui / non ou 0 / 1", "yes / no or 0 / 1"),
  }[type];
}

/** Choix par défaut d'un nouveau bloc : premières variables compatibles, toutes différentes. */
export function defaultSlots(project: Project, kind: ReportBlockKind): Partial<ReportBlock> {
  const taken = new Set<string>();
  const patch: Partial<ReportBlock> = {};
  for (const slot of chartSlots(kind)) {
    if (slot.optional) continue;
    const options = slotOptions(project, slot.type).filter((variable) => !taken.has(variable.name));
    const preferred =
      kind === "pyramid" && slot.key === "variable2"
        ? options.find((variable) => /sex|genre|gender/i.test(variable.name)) ?? options[0]
        : kind === "pyramid" && slot.key === "variable"
          ? options.find((variable) => /age/i.test(variable.name)) ?? options[0]
          : kind === "map" && slot.key === "variable"
            ? options.find((variable) => /^lat/i.test(variable.name))
            : kind === "map" && slot.key === "variable2"
              ? options.find((variable) => /^(lon|lng)/i.test(variable.name))
              : kind === "zscore"
                ? options.find((variable) => /(whz|haz|waz|baz|z_?score|zscore)/i.test(variable.name)) ?? options[0]
                : options[0];
    if (preferred) {
      patch[slot.key] = preferred.name;
      taken.add(preferred.name);
    }
  }
  if (kind === "correlation") {
    patch.variables = slotOptions(project, "numeric").slice(0, 6).map((variable) => variable.name);
  }
  return patch;
}

// ---------------------------------------------------------------------------
// Lecture des valeurs
// ---------------------------------------------------------------------------

function cells(project: Project, name: string): (CellValue | null)[] {
  const table = project.clean.table;
  const column = getColumn(table, name);
  const variable = project.codebook.find((item) => item.name === name);
  const missing = new Set((variable?.missingValues ?? []).map(String));
  const out: (CellValue | null)[] = new Array(table.rowCount);
  for (let i = 0; i < table.rowCount; i += 1) {
    const value = column ? cellOf(column, i) : null;
    out[i] = value === null || value === "" || (missing.size && missing.has(String(value))) ? null : value;
  }
  return out;
}

function toNumber(value: CellValue | null): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number(value.trim().replace(",", "."));
    return value.trim() !== "" && Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function numbers(project: Project, name: string) {
  return cells(project, name).map(toNumber);
}

function labels(project: Project, name: string) {
  return cells(project, name).map((value) => (value === null ? null : String(value)));
}

const DAY = 86_400_000;

/** « 2026-03-14 », « 2026-03-14T10:00 » ou « 14/03/2026 » → jour (UTC, minuit). */
export function parseDay(value: CellValue | null): number | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (match) return checkedDay(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(text);
  if (match) return checkedDay(Number(match[3]), Number(match[2]), Number(match[1]));
  return null;
}

function checkedDay(year: number, month: number, day: number) {
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null;
}

function isoDay(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Petits outils statistiques
// ---------------------------------------------------------------------------

function sortedOf(values: number[]) {
  return Float64Array.from(values).sort();
}

function quantile(sorted: Float64Array, q: number) {
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const next = sorted[base + 1];
  return next === undefined ? sorted[base] : sorted[base] + (pos - base) * (next - sorted[base]);
}

function meanSd(values: number[]) {
  const n = values.length;
  let sum = 0;
  for (const value of values) sum += value;
  const mean = n ? sum / n : NaN;
  let squares = 0;
  for (const value of values) squares += (value - mean) ** 2;
  return { n, mean, sd: n > 1 ? Math.sqrt(squares / (n - 1)) : NaN };
}

const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];

/** Quantile 97,5 % de Student (IC à 95 %), arrondi par excès entre les valeurs tabulées. */
export function tCritical(df: number) {
  if (df < 1) return NaN;
  if (df <= 30) return T975[Math.floor(df) - 1];
  if (df <= 40) return 2.042;
  if (df <= 60) return 2.021;
  if (df <= 120) return 2.0;
  return 1.96;
}

export function pearson(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  const r = sxy / Math.sqrt(sxx * syy);
  const slope = sxy / sxx;
  return { r, slope, intercept: my - slope * mx, n };
}

function normalPdf(x: number) {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Pas « rond » (1, 2, 2,5, 5 × 10^k). */
function niceStep(raw: number) {
  if (!(raw > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
}

/** Modalités par effectif décroissant ; au-delà de `limit`, le reste devient « Autres ». */
function topLevels(values: (string | null)[], limit: number) {
  const counts = new Map<string, number>();
  for (const value of values) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr", { numeric: true }));
  const kept = ordered.slice(0, limit).map(([label]) => label);
  const other = ordered.length > limit;
  return {
    levels: other ? [...kept, OTHER()] : kept,
    total: ordered.length,
    map: (value: string | null) => (value === null ? null : kept.includes(value) ? value : other ? OTHER() : null),
  };
}

const OTHER = () => tr("Autres", "Other");

// ---------------------------------------------------------------------------
// Contrôle des variables choisies
// ---------------------------------------------------------------------------

type Resolved = { variables: Partial<Record<SlotKey, CodebookVariable>>; issues: ChartIssue[] };

function resolveSlots(project: Project, block: ReportBlock): Resolved {
  const issues: ChartIssue[] = [];
  const variables: Partial<Record<SlotKey, CodebookVariable>> = {};
  const seen = new Map<string, string>();
  for (const slot of chartSlots(block.kind)) {
    const name = block[slot.key];
    if (!name) {
      if (!slot.optional) {
        issues.push({ level: "error", text: tr(`Choisissez la variable « ${slot.label} ».`, `Choose the “${slot.label}” variable.`) });
      }
      continue;
    }
    const variable = project.codebook.find((item) => item.name === name);
    if (!variable) {
      issues.push({
        level: "error",
        text: tr(
          `La variable « ${name} » n'existe plus dans le projet ou est exclue de l'export : choisissez-en une autre.`,
          `The variable “${name}” no longer exists in the project or is excluded from the export: choose another one.`,
        ),
      });
      continue;
    }
    if (!usable(variable)) {
      issues.push({
        level: "error",
        text: tr(`« ${name} » est un identifiant : un graphique n'aurait pas de sens.`, `“${name}” is an identifier: a chart would be meaningless.`),
      });
      continue;
    }
    if (!slotOptions(project, slot.type).includes(variable)) {
      issues.push({
        level: "error",
        text: tr(
          `« ${name} » n'est pas ${typeName(slot.type)} : elle ne convient pas pour « ${slot.label} ».`,
          `“${name}” is not ${typeName(slot.type)}: it does not fit “${slot.label}”.`,
        ),
      });
      continue;
    }
    const previous = seen.get(name);
    if (previous) {
      issues.push({
        level: "error",
        text: tr(
          `La même variable « ${name} » est choisie pour « ${previous} » et « ${slot.label} » : choisissez deux variables différentes.`,
          `The same variable “${name}” is chosen for “${previous}” and “${slot.label}”: choose two different variables.`,
        ),
      });
      continue;
    }
    seen.set(name, slot.label);
    variables[slot.key] = variable;
  }
  return { variables, issues };
}

function excludedNote(used: number, total: number): ChartIssue | null {
  const excluded = total - used;
  if (excluded <= 0) return null;
  return {
    level: "info",
    text: tr(
      `${formatNumber(used)} lignes utilisées sur ${formatNumber(total)} : ${formatNumber(excluded)} exclues (valeur vide, code manquant ou invalide).`,
      `${formatNumber(used)} rows used out of ${formatNumber(total)}: ${formatNumber(excluded)} left out (empty, missing code or invalid value).`,
    ),
  };
}

function tooFew(used: number, min: number): ChartIssue | null {
  if (used >= min) return null;
  return {
    level: "error",
    text: tr(
      `Trop peu de données : ${formatNumber(used)} ligne(s) exploitable(s), il en faut au moins ${min} pour ce graphique.`,
      `Too little data: ${formatNumber(used)} usable row(s), this chart needs at least ${min}.`,
    ),
  };
}

function capped(levels: { total: number }, limit: number, what: string): ChartIssue | null {
  if (levels.total <= limit) return null;
  return {
    level: "warning",
    text: tr(
      `${what} : ${levels.total} modalités ; les ${limit} plus fréquentes sont montrées, les autres sont regroupées dans « Autres ».`,
      `${what}: ${levels.total} categories; the ${limit} most frequent are shown, the others are grouped as “Other”.`,
    ),
  };
}

// ---------------------------------------------------------------------------
// Résultats
// ---------------------------------------------------------------------------

export type BoxGroup = { group: string; n: number; min: number; q1: number; median: number; q3: number; max: number; low: number; high: number; outliers: number[]; outlierCount: number };
export type ScatterPoint = { x: number; y: number; group?: string };
export type Period = { key: string; label: string; count: number; mean: number | null };
export type MapPoint = { lat: number; lon: number; n: number; group?: string };
export type SurvivalCurve = { group: string; n: number; events: number; median: number | null; steps: Array<{ t: number; s: number; atRisk: number }> };

export type ChartData =
  | { kind: "boxplot"; groups: BoxGroup[] }
  | { kind: "means"; groups: Array<{ group: string; n: number; mean: number; sd: number; low: number; high: number }> }
  | { kind: "scatter"; points: ScatterPoint[]; groups: string[]; fit: { r: number; slope: number; intercept: number; n: number } | null; xDomain: [number, number] }
  | { kind: "timeline"; interval: "day" | "week" | "month"; periods: Period[]; withMean: boolean }
  | { kind: "stacked"; bars: Array<{ bar: string; n: number; shares: Record<string, number>; counts: Record<string, number> }>; parts: string[] }
  | { kind: "pyramid"; left: string; right: string; bands: Array<{ band: string; left: number; right: number }> }
  | { kind: "map"; points: MapPoint[]; groups: string[]; bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number }; precision: number }
  | { kind: "zscore"; bins: Array<{ x: number; label: string; observed: number; expected: number }>; mean: number; sd: number; n: number; below2: number; below3: number }
  | { kind: "survival"; curves: SurvivalCurve[] }
  | { kind: "correlation"; names: string[]; matrix: Array<Array<{ r: number | null; n: number }>> };

export type ChartComputation = {
  issues: ChartIssue[];
  /** Phrases de lecture, reprises dans les exports. */
  summary: string[];
  table?: ChartTable;
  data?: ChartData;
};

const fail = (issues: ChartIssue[]): ChartComputation => ({ issues, summary: [] });
const hasError = (issues: ChartIssue[]) => issues.some((issue) => issue.level === "error");
const push = (issues: ChartIssue[], ...items: (ChartIssue | null)[]) => {
  for (const item of items) if (item) issues.push(item);
};

/** Contrôles seuls, pour les graphiques historiques (histogramme, fréquences, tableau croisé, complétude). */
export function basicChartIssues(project: Project, block: ReportBlock): ChartIssue[] {
  if (block.kind === "completeness") {
    const missing = (block.variables ?? []).filter((name) => !project.codebook.some((variable) => variable.name === name));
    return missing.length
      ? [
          {
            level: "warning",
            text: tr(
              `${missing.length} variable(s) choisie(s) n'existent plus ou sont exclues de l'export : ${missing.slice(0, 5).join(", ")}. Elles sont ignorées.`,
              `${missing.length} chosen variable(s) no longer exist or are excluded from the export: ${missing.slice(0, 5).join(", ")}. They are ignored.`,
            ),
          },
        ]
      : [];
  }
  const { variables, issues } = resolveSlots(project, block);
  if (hasError(issues)) return issues;
  const total = project.clean.table.rowCount;
  if (block.kind === "histogram" && variables.variable) {
    const used = numbers(project, variables.variable.name).filter((value) => value !== null).length;
    push(issues, tooFew(used, 2), excludedNote(used, total));
  }
  if (block.kind === "frequencies" && variables.variable) {
    const values = labels(project, variables.variable.name);
    const levels = topLevels(values, 8);
    push(issues, capped(levels, 8, variables.variable.name));
  }
  if (block.kind === "crosstab" && variables.variable && variables.variable2) {
    const rows = topLevels(labels(project, variables.variable.name), 1000).total;
    const cols = topLevels(labels(project, variables.variable2.name), 1000).total;
    if (cols > 6 || rows > 20) {
      issues.push({
        level: "info",
        text: tr(
          "Plus de 6 colonnes ou 20 lignes : Word et PowerPoint reçoivent le tableau seul, sans graphique.",
          "More than 6 columns or 20 rows: Word and PowerPoint get the table only, without a chart.",
        ),
      });
    }
  }
  return issues;
}

/** Variables réellement montrées par le bloc « Complétude » (vide = toutes). */
export function completenessVariables(project: Project, block: Pick<ReportBlock, "variables">) {
  const chosen = new Set(block.variables ?? []);
  return chosen.size ? project.codebook.filter((variable) => chosen.has(variable.name)) : project.codebook;
}

export function computeChart(project: Project, block: ReportBlock): ChartComputation {
  if (!isAdvancedKind(block.kind)) return { issues: basicChartIssues(project, block), summary: [] };
  try {
    switch (block.kind) {
      case "boxplot":
        return boxplot(project, block);
      case "means":
        return means(project, block);
      case "scatter":
        return scatter(project, block);
      case "timeline":
        return timeline(project, block);
      case "stacked":
        return stacked(project, block);
      case "pyramid":
        return pyramid(project, block);
      case "map":
        return geoMap(project, block);
      case "zscore":
        return zscore(project, block);
      case "survival":
        return survival(project, block);
      case "correlation":
        return correlation(project, block);
    }
  } catch {
    return fail([{ level: "error", text: tr("Ce graphique n'a pas pu être calculé avec ces variables.", "This chart could not be computed with these variables.") }]);
  }
}

function boxplot(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const measure = variables.variable;
  if (!measure || hasError(issues)) return fail(issues);
  const values = numbers(project, measure.name);
  const groupsRaw = variables.variable2 ? labels(project, variables.variable2.name) : values.map(() => tr("Ensemble", "All"));
  const levels = topLevels(groupsRaw, MAX_GROUPS);
  const buckets = new Map<string, number[]>();
  let used = 0;
  values.forEach((value, index) => {
    const group = levels.map(groupsRaw[index]);
    if (value === null || group === null) return;
    used += 1;
    const list = buckets.get(group) ?? [];
    list.push(value);
    buckets.set(group, list);
  });
  push(issues, tooFew(used, 5), excludedNote(used, values.length), variables.variable2 ? capped(levels, MAX_GROUPS, variables.variable2.name) : null);
  if (hasError(issues)) return fail(issues);
  const groups: BoxGroup[] = [];
  const small: string[] = [];
  for (const group of levels.levels) {
    const list = buckets.get(group);
    if (!list) continue;
    if (list.length < 5) {
      small.push(group);
      continue;
    }
    const sorted = sortedOf(list);
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const lowFence = q1 - 1.5 * iqr;
    const highFence = q3 + 1.5 * iqr;
    let low = q1;
    let high = q3;
    const outliers: number[] = [];
    let outlierCount = 0;
    for (const value of sorted) {
      if (value < lowFence || value > highFence) {
        outlierCount += 1;
        if (outliers.length < 40) outliers.push(value);
      } else {
        if (value < low) low = value;
        if (value > high) high = value;
      }
    }
    groups.push({ group, n: sorted.length, min: sorted[0], q1, median: quantile(sorted, 0.5), q3, max: sorted[sorted.length - 1], low, high, outliers, outlierCount });
  }
  if (small.length) {
    issues.push({
      level: "warning",
      text: tr(
        `Groupe(s) de moins de 5 valeurs non dessiné(s) (quartiles instables) : ${small.join(", ")}.`,
        `Group(s) with fewer than 5 values not drawn (unstable quartiles): ${small.join(", ")}.`,
      ),
    });
  }
  if (!groups.length) return fail([...issues, { level: "error", text: tr("Aucun groupe n'a 5 valeurs ou plus.", "No group has 5 values or more.") }]);
  const outlierTotal = groups.reduce((sum, group) => sum + group.outlierCount, 0);
  return {
    issues,
    data: { kind: "boxplot", groups },
    summary: [
      ...groups.slice(0, 6).map((group) =>
        tr(
          `${group.group} : médiane ${fmt(group.median)} (quartiles ${fmt(group.q1)} – ${fmt(group.q3)}), n = ${formatNumber(group.n)}.`,
          `${group.group}: median ${fmt(group.median)} (quartiles ${fmt(group.q1)} – ${fmt(group.q3)}), n = ${formatNumber(group.n)}.`,
        ),
      ),
      ...(outlierTotal
        ? [tr(`${formatNumber(outlierTotal)} valeur(s) au-delà de 1,5 × l'écart interquartile (points isolés), à vérifier.`, `${formatNumber(outlierTotal)} value(s) beyond 1.5 × the interquartile range (isolated points), to check.`)]
        : []),
    ],
    table: {
      headers: [tr("Groupe", "Group"), "n", "Min", "Q1", tr("Médiane", "Median"), "Q3", "Max", tr("Points isolés", "Outliers")],
      rows: groups.map((group) => [group.group, String(group.n), fmt(group.min, 2), fmt(group.q1, 2), fmt(group.median, 2), fmt(group.q3, 2), fmt(group.max, 2), String(group.outlierCount)]),
    },
  };
}

function means(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const measure = variables.variable;
  const factor = variables.variable2;
  if (!measure || !factor || hasError(issues)) return fail(issues);
  const values = numbers(project, measure.name);
  const groupsRaw = labels(project, factor.name);
  const levels = topLevels(groupsRaw, MAX_GROUPS);
  const buckets = new Map<string, number[]>();
  let used = 0;
  values.forEach((value, index) => {
    const group = levels.map(groupsRaw[index]);
    if (value === null || group === null) return;
    used += 1;
    const list = buckets.get(group) ?? [];
    list.push(value);
    buckets.set(group, list);
  });
  push(issues, tooFew(used, 4), excludedNote(used, values.length), capped(levels, MAX_GROUPS, factor.name));
  if (hasError(issues)) return fail(issues);
  const groups = [];
  const dropped: string[] = [];
  const small: string[] = [];
  for (const group of levels.levels) {
    const list = buckets.get(group);
    if (!list) continue;
    if (list.length < 2) {
      dropped.push(group);
      continue;
    }
    const { n, mean, sd } = meanSd(list);
    const half = tCritical(n - 1) * (sd / Math.sqrt(n));
    if (n < 10) small.push(group);
    groups.push({ group, n, mean, sd, low: mean - half, high: mean + half });
  }
  if (dropped.length) issues.push({ level: "warning", text: tr(`Groupe(s) d'une seule valeur exclu(s) (pas d'intervalle possible) : ${dropped.join(", ")}.`, `Single-value group(s) left out (no interval possible): ${dropped.join(", ")}.`) });
  if (small.length) issues.push({ level: "warning", text: tr(`Moins de 10 valeurs dans : ${small.join(", ")}. L'intervalle y est très large : interprétez avec prudence.`, `Fewer than 10 values in: ${small.join(", ")}. The interval is very wide there: interpret with care.`) });
  if (groups.length < 2) return fail([...issues, { level: "error", text: tr("Il faut au moins deux groupes d'au moins 2 valeurs pour comparer des moyennes.", "At least two groups of at least 2 values are needed to compare means.") }]);
  return {
    issues,
    data: { kind: "means", groups },
    summary: groups.slice(0, 6).map((group) =>
      tr(
        `${group.group} : moyenne ${fmt(group.mean, 2)} (IC 95 % ${fmt(group.low, 2)} – ${fmt(group.high, 2)}), n = ${formatNumber(group.n)}.`,
        `${group.group}: mean ${fmt(group.mean, 2)} (95% CI ${fmt(group.low, 2)} – ${fmt(group.high, 2)}), n = ${formatNumber(group.n)}.`,
      ),
    ),
    table: {
      headers: [tr("Groupe", "Group"), "n", tr("Moyenne", "Mean"), tr("Écart-type", "SD"), tr("IC 95 % bas", "95% CI low"), tr("IC 95 % haut", "95% CI high")],
      rows: groups.map((group) => [group.group, String(group.n), fmt(group.mean, 2), fmt(group.sd, 2), fmt(group.low, 2), fmt(group.high, 2)]),
    },
  };
}

function scatter(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const xVar = variables.variable;
  const yVar = variables.variable2;
  if (!xVar || !yVar || hasError(issues)) return fail(issues);
  const xs = numbers(project, xVar.name);
  const ys = numbers(project, yVar.name);
  const colorRaw = variables.variable3 ? labels(project, variables.variable3.name) : null;
  const levels = colorRaw ? topLevels(colorRaw, MAX_COLOR_GROUPS) : null;
  const px: number[] = [];
  const py: number[] = [];
  const pg: (string | undefined)[] = [];
  xs.forEach((x, index) => {
    const y = ys[index];
    if (x === null || y === null) return;
    px.push(x);
    py.push(y);
    pg.push(levels ? levels.map(colorRaw![index]) ?? tr("Non renseigné", "Not given") : undefined);
  });
  push(issues, tooFew(px.length, 3), excludedNote(px.length, xs.length), levels && variables.variable3 ? capped(levels, MAX_COLOR_GROUPS, variables.variable3.name) : null);
  if (hasError(issues)) return fail(issues);
  const fit = pearson(px, py);
  if (!fit) issues.push({ level: "warning", text: tr("Une des deux variables ne varie pas : pas de droite de tendance possible.", "One of the two variables does not vary: no trend line possible.") });
  if (px.length < 30) issues.push({ level: "warning", text: tr("Moins de 30 points : le coefficient de corrélation est peu fiable.", "Fewer than 30 points: the correlation coefficient is unreliable.") });
  const step = Math.max(1, Math.ceil(px.length / MAX_POINTS));
  if (step > 1) {
    issues.push({
      level: "info",
      text: tr(
        `${formatNumber(px.length)} points : 1 sur ${step} est dessiné pour rester lisible ; les calculs portent sur tous.`,
        `${formatNumber(px.length)} points: 1 in ${step} is drawn to stay readable; the figures use all of them.`,
      ),
    });
  }
  const points: ScatterPoint[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < px.length; i += 1) {
    if (px[i] < minX) minX = px[i];
    if (px[i] > maxX) maxX = px[i];
    if (i % step === 0) points.push({ x: px[i], y: py[i], group: pg[i] });
  }
  const strength = (r: number) => {
    const a = Math.abs(r);
    return a < 0.1 ? tr("nulle", "none") : a < 0.3 ? tr("faible", "weak") : a < 0.5 ? tr("modérée", "moderate") : a < 0.7 ? tr("forte", "strong") : tr("très forte", "very strong");
  };
  return {
    issues,
    data: { kind: "scatter", points, groups: levels?.levels ?? [], fit, xDomain: [minX, maxX] },
    summary: fit
      ? [
          tr(
            `Corrélation de Pearson r = ${fmt(fit.r, 2)} (${strength(fit.r)}, ${fit.r >= 0 ? "positive" : "négative"}), n = ${formatNumber(fit.n)}. Droite : ${yVar.name} ≈ ${fmt(fit.intercept, 3)} + ${fmt(fit.slope, 3)} × ${xVar.name}.`,
            `Pearson correlation r = ${fmt(fit.r, 2)} (${strength(fit.r)}, ${fit.r >= 0 ? "positive" : "negative"}), n = ${formatNumber(fit.n)}. Line: ${yVar.name} ≈ ${fmt(fit.intercept, 3)} + ${fmt(fit.slope, 3)} × ${xVar.name}.`,
          ),
          tr("Une corrélation ne prouve pas un lien de cause à effet.", "A correlation does not prove cause and effect."),
        ]
      : [],
    table: fit
      ? {
          headers: [tr("Indicateur", "Indicator"), tr("Valeur", "Value")],
          rows: [
            ["n", formatNumber(fit.n)],
            ["r (Pearson)", fmt(fit.r, 3)],
            ["r²", fmt(fit.r * fit.r, 3)],
            [tr("Pente", "Slope"), fmt(fit.slope, 4)],
            [tr("Ordonnée à l'origine", "Intercept"), fmt(fit.intercept, 4)],
          ],
        }
      : undefined,
  };
}

function periodStart(time: number, interval: "day" | "week" | "month") {
  if (interval === "day") return time;
  const date = new Date(time);
  if (interval === "month") return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const weekday = (date.getUTCDay() + 6) % 7; // lundi = 0
  return time - weekday * DAY;
}

function nextPeriod(time: number, interval: "day" | "week" | "month") {
  if (interval === "day") return time + DAY;
  if (interval === "week") return time + 7 * DAY;
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function periodLabel(time: number, interval: "day" | "week" | "month") {
  const iso = isoDay(time);
  if (interval === "month") return iso.slice(0, 7);
  if (interval === "week") return tr(`sem. ${iso}`, `wk ${iso}`);
  return iso;
}

function timeline(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const dateVar = variables.variable;
  if (!dateVar || hasError(issues)) return fail(issues);
  const raw = cells(project, dateVar.name);
  const days = raw.map(parseDay);
  const measure = variables.variable2 ? numbers(project, variables.variable2.name) : null;
  let used = 0;
  let unreadable = 0;
  let min = Infinity;
  let max = -Infinity;
  days.forEach((day, index) => {
    if (day === null) {
      if (raw[index] !== null) unreadable += 1;
      return;
    }
    used += 1;
    if (day < min) min = day;
    if (day > max) max = day;
  });
  if (unreadable) {
    issues.push({
      level: "warning",
      text: tr(
        `${formatNumber(unreadable)} date(s) illisible(s) ignorée(s) (formats lus : AAAA-MM-JJ ou JJ/MM/AAAA).`,
        `${formatNumber(unreadable)} unreadable date(s) ignored (formats read: YYYY-MM-DD or DD/MM/YYYY).`,
      ),
    });
  }
  push(issues, tooFew(used, 2), excludedNote(used, raw.length));
  if (hasError(issues)) return fail(issues);
  const spanDays = (max - min) / DAY;
  const interval = block.interval ?? (spanDays <= 62 ? "day" : spanDays <= 730 ? "week" : "month");
  const start = periodStart(min, interval);
  const keys: number[] = [];
  for (let time = start; time <= max; time = nextPeriod(time, interval)) {
    keys.push(time);
    if (keys.length > MAX_PERIODS) {
      return fail([
        ...issues,
        {
          level: "error",
          text: tr(
            `Plus de ${MAX_PERIODS} périodes entre le ${isoDay(min)} et le ${isoDay(max)} : choisissez un regroupement plus large (semaine ou mois), ou vérifiez les dates aberrantes.`,
            `More than ${MAX_PERIODS} periods between ${isoDay(min)} and ${isoDay(max)}: choose a wider grouping (week or month), or check for aberrant dates.`,
          ),
        },
      ]);
    }
  }
  const index = new Map(keys.map((key, position) => [key, position]));
  const counts = new Array<number>(keys.length).fill(0);
  const sums = new Array<number>(keys.length).fill(0);
  const filled = new Array<number>(keys.length).fill(0);
  days.forEach((day, row) => {
    if (day === null) return;
    const position = index.get(periodStart(day, interval))!;
    counts[position] += 1;
    const value = measure?.[row];
    if (value !== null && value !== undefined) {
      sums[position] += value;
      filled[position] += 1;
    }
  });
  const periods: Period[] = keys.map((key, position) => ({
    key: isoDay(key),
    label: periodLabel(key, interval),
    count: counts[position],
    mean: filled[position] ? sums[position] / filled[position] : null,
  }));
  if (spanDays > 3650) issues.push({ level: "warning", text: tr("Les dates couvrent plus de 10 ans : vérifiez qu'il n'y a pas d'erreur de saisie (année).", "The dates span more than 10 years: check for typing errors (year).") });
  const peak = periods.reduce((best, period) => (period.count > best.count ? period : best), periods[0]);
  const intervalName = { day: tr("jour", "day"), week: tr("semaine", "week"), month: tr("mois", "month") }[interval];
  return {
    issues,
    data: { kind: "timeline", interval, periods, withMean: Boolean(measure) },
    summary: [
      tr(
        `Du ${isoDay(min)} au ${isoDay(max)} : ${formatNumber(used)} fiches, regroupées par ${intervalName}. Pic : ${formatNumber(peak.count)} (${peak.label}).`,
        `From ${isoDay(min)} to ${isoDay(max)}: ${formatNumber(used)} records, grouped by ${intervalName}. Peak: ${formatNumber(peak.count)} (${peak.label}).`,
      ),
    ],
    table: {
      headers: [tr("Période", "Period"), tr("Fiches", "Records"), ...(measure && variables.variable2 ? [tr(`Moyenne ${variables.variable2.name}`, `Mean ${variables.variable2.name}`)] : [])],
      rows: periods.map((period) => [period.label, String(period.count), ...(measure ? [period.mean === null ? "—" : fmt(period.mean, 2)] : [])]),
    },
  };
}

function stacked(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const barVar = variables.variable;
  const partVar = variables.variable2;
  if (!barVar || !partVar || hasError(issues)) return fail(issues);
  const barsRaw = labels(project, barVar.name);
  const partsRaw = labels(project, partVar.name);
  const barLevels = topLevels(barsRaw, MAX_GROUPS);
  const partLevels = topLevels(partsRaw, MAX_PARTS);
  const counts = new Map<string, Map<string, number>>();
  let used = 0;
  barsRaw.forEach((value, index) => {
    const bar = barLevels.map(value);
    const part = partLevels.map(partsRaw[index]);
    if (bar === null || part === null) return;
    used += 1;
    const inner = counts.get(bar) ?? new Map<string, number>();
    inner.set(part, (inner.get(part) ?? 0) + 1);
    counts.set(bar, inner);
  });
  push(issues, tooFew(used, 2), excludedNote(used, barsRaw.length), capped(barLevels, MAX_GROUPS, barVar.name), capped(partLevels, MAX_PARTS, partVar.name));
  if (hasError(issues)) return fail(issues);
  const bars = barLevels.levels
    .filter((bar) => counts.has(bar))
    .map((bar) => {
      const inner = counts.get(bar)!;
      const n = [...inner.values()].reduce((sum, value) => sum + value, 0);
      const shares: Record<string, number> = {};
      const raw: Record<string, number> = {};
      for (const part of partLevels.levels) {
        raw[part] = inner.get(part) ?? 0;
        shares[part] = n ? (raw[part] / n) * 100 : 0;
      }
      return { bar, n, shares, counts: raw };
    });
  const small = bars.filter((bar) => bar.n < 20).map((bar) => bar.bar);
  if (small.length) issues.push({ level: "warning", text: tr(`Moins de 20 fiches dans : ${small.join(", ")}. Leurs pourcentages bougent beaucoup d'une fiche à l'autre.`, `Fewer than 20 records in: ${small.join(", ")}. Their percentages swing a lot from one record to the next.`) });
  const first = partLevels.levels[0];
  return {
    issues,
    data: { kind: "stacked", bars, parts: partLevels.levels },
    summary: first
      ? [
          tr(
            `Part de « ${first} » : de ${fmt(Math.min(...bars.map((bar) => bar.shares[first])))} % à ${fmt(Math.max(...bars.map((bar) => bar.shares[first])))} % selon ${barVar.name}.`,
            `Share of “${first}”: from ${fmt(Math.min(...bars.map((bar) => bar.shares[first])))}% to ${fmt(Math.max(...bars.map((bar) => bar.shares[first])))}% depending on ${barVar.name}.`,
          ),
        ]
      : [],
    table: {
      headers: [barVar.name, "n", ...partLevels.levels.map((part) => `${part} (%)`)],
      rows: bars.map((bar) => [bar.bar, String(bar.n), ...partLevels.levels.map((part) => fmt(bar.shares[part]))]),
    },
  };
}

function pyramid(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const ageVar = variables.variable;
  const sexVar = variables.variable2;
  if (!ageVar || !sexVar || hasError(issues)) return fail(issues);
  const ages = numbers(project, ageVar.name);
  const sexes = labels(project, sexVar.name);
  const sexLevels = topLevels(sexes, 1000);
  if (sexLevels.total !== 2) {
    return fail([
      ...issues,
      {
        level: "error",
        text: tr(
          `Une pyramide oppose exactement 2 modalités ; « ${sexVar.name} » en a ${sexLevels.total} (${sexLevels.levels.slice(0, 6).join(", ")}). Recodez la variable ou utilisez « Barres empilées à 100 % ».`,
          `A pyramid opposes exactly 2 categories; “${sexVar.name}” has ${sexLevels.total} (${sexLevels.levels.slice(0, 6).join(", ")}). Recode the variable or use “100% stacked bars”.`,
        ),
      },
    ]);
  }
  const [left, right] = [...sexLevels.levels].sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
  let negative = 0;
  const valid: Array<{ age: number; sex: string }> = [];
  ages.forEach((age, index) => {
    const sex = sexes[index];
    if (age === null || sex === null) return;
    if (age < 0) {
      negative += 1;
      return;
    }
    valid.push({ age, sex });
  });
  if (negative) issues.push({ level: "warning", text: tr(`${formatNumber(negative)} âge(s) négatif(s) ignoré(s).`, `${formatNumber(negative)} negative age(s) ignored.`) });
  push(issues, tooFew(valid.length, 10), excludedNote(valid.length, ages.length));
  if (hasError(issues)) return fail(issues);
  let min = Infinity;
  let max = -Infinity;
  for (const item of valid) {
    if (item.age < min) min = item.age;
    if (item.age > max) max = item.age;
  }
  const requested = block.bandWidth && block.bandWidth > 0 ? block.bandWidth : niceStep((max - min) / 10 || 1);
  let width = requested;
  if ((max - min) / width > 40) {
    width = niceStep((max - min) / 40);
    issues.push({ level: "warning", text: tr(`Tranches de ${fmt(requested)} trop fines (plus de 40) : élargies à ${fmt(width)}.`, `Bands of ${fmt(requested)} too narrow (more than 40): widened to ${fmt(width)}.`) });
  }
  const start = Math.floor(min / width) * width;
  const count = Math.max(1, Math.floor((max - start) / width) + 1);
  const bands = Array.from({ length: count }, (_, position) => ({
    band: `${fmt(start + position * width)}–${fmt(start + (position + 1) * width)}`,
    left: 0,
    right: 0,
  }));
  for (const item of valid) {
    const band = bands[Math.min(count - 1, Math.floor((item.age - start) / width))];
    if (item.sex === left) band.left += 1;
    else band.right += 1;
  }
  const leftTotal = bands.reduce((sum, band) => sum + band.left, 0);
  const rightTotal = valid.length - leftTotal;
  return {
    issues,
    data: { kind: "pyramid", left, right, bands },
    summary: [
      tr(
        `${left} : ${formatNumber(leftTotal)} (${fmt((leftTotal / valid.length) * 100)} %) · ${right} : ${formatNumber(rightTotal)} (${fmt((rightTotal / valid.length) * 100)} %). Âges de ${fmt(min)} à ${fmt(max)}, tranches de ${fmt(width)}.`,
        `${left}: ${formatNumber(leftTotal)} (${fmt((leftTotal / valid.length) * 100)}%) · ${right}: ${formatNumber(rightTotal)} (${fmt((rightTotal / valid.length) * 100)}%). Ages from ${fmt(min)} to ${fmt(max)}, bands of ${fmt(width)}.`,
      ),
    ],
    table: { headers: [tr("Tranche", "Band"), left, right], rows: bands.map((band) => [band.band, String(band.left), String(band.right)]) },
  };
}

function geoMap(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const latVar = variables.variable;
  const lonVar = variables.variable2;
  if (!latVar || !lonVar || hasError(issues)) return fail(issues);
  const precision = Math.min(4, Math.max(1, Math.round(block.precision ?? 2)));
  const lats = numbers(project, latVar.name);
  const lons = numbers(project, lonVar.name);
  const colorRaw = variables.variable3 ? labels(project, variables.variable3.name) : null;
  const levels = colorRaw ? topLevels(colorRaw, MAX_COLOR_GROUPS) : null;
  let outOfRange = 0;
  let zero = 0;
  let swapped = 0;
  const factor = 10 ** precision;
  const cellsByKey = new Map<string, MapPoint>();
  let used = 0;
  lats.forEach((lat, index) => {
    const lon = lons[index];
    if (lat === null || lon === null) return;
    if (lat === 0 && lon === 0) {
      zero += 1;
      return;
    }
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      outOfRange += 1;
      if (Math.abs(lon) <= 90 && Math.abs(lat) <= 180) swapped += 1;
      return;
    }
    used += 1;
    const rLat = Math.round(lat * factor) / factor;
    const rLon = Math.round(lon * factor) / factor;
    const group = levels ? levels.map(colorRaw![index]) ?? tr("Non renseigné", "Not given") : undefined;
    const key = `${rLat}|${rLon}|${group ?? ""}`;
    const existing = cellsByKey.get(key);
    if (existing) existing.n += 1;
    else cellsByKey.set(key, { lat: rLat, lon: rLon, n: 1, group });
  });
  if (zero) issues.push({ level: "warning", text: tr(`${formatNumber(zero)} point(s) en (0 ; 0) ignoré(s) : GPS non capté le plus souvent.`, `${formatNumber(zero)} point(s) at (0; 0) ignored: usually no GPS fix.`) });
  if (outOfRange) {
    issues.push({
      level: "warning",
      text:
        swapped > outOfRange / 2
          ? tr(`${formatNumber(outOfRange)} coordonnée(s) hors limites : latitude et longitude semblent inversées.`, `${formatNumber(outOfRange)} coordinate(s) out of range: latitude and longitude look swapped.`)
          : tr(`${formatNumber(outOfRange)} coordonnée(s) hors limites (latitude ±90, longitude ±180) ignorée(s).`, `${formatNumber(outOfRange)} coordinate(s) out of range (latitude ±90, longitude ±180) ignored.`),
    });
  }
  push(issues, tooFew(used, 1), excludedNote(used, lats.length), levels && variables.variable3 ? capped(levels, MAX_COLOR_GROUPS, variables.variable3.name) : null);
  if (hasError(issues)) return fail(issues);
  if (precision >= 3) {
    issues.push({
      level: "warning",
      text: tr(
        `Précision de ${precision} décimales (≈ ${precision === 3 ? "110 m" : "11 m"}) : un point peut désigner un ménage. Ne publiez cette carte que si le consentement et l'avis éthique le permettent.`,
        `Precision of ${precision} decimals (≈ ${precision === 3 ? "110 m" : "11 m"}): a point can identify a household. Only publish this map if consent and ethics approval allow it.`,
      ),
    });
  }
  let points = [...cellsByKey.values()];
  if (points.length > MAX_POINTS) {
    points = points.sort((a, b) => b.n - a.n).slice(0, MAX_POINTS);
    issues.push({ level: "info", text: tr(`Plus de ${MAX_POINTS} emplacements : les plus chargés sont dessinés.`, `More than ${MAX_POINTS} locations: the busiest are drawn.`) });
  }
  const bounds = points.reduce(
    (box, point) => ({
      minLat: Math.min(box.minLat, point.lat),
      maxLat: Math.max(box.maxLat, point.lat),
      minLon: Math.min(box.minLon, point.lon),
      maxLon: Math.max(box.maxLon, point.lon),
    }),
    { minLat: Infinity, maxLat: -Infinity, minLon: Infinity, maxLon: -Infinity },
  );
  return {
    issues,
    data: { kind: "map", points, groups: levels?.levels ?? [], bounds, precision },
    summary: [
      tr(
        `${formatNumber(used)} fiches géolocalisées sur ${formatNumber(cellsByKey.size)} emplacement(s), coordonnées arrondies à ${precision} décimale(s).`,
        `${formatNumber(used)} geolocated records at ${formatNumber(cellsByKey.size)} location(s), coordinates rounded to ${precision} decimal(s).`,
      ),
    ],
    table: {
      headers: [tr("Zone", "Area"), "Latitude", "Longitude"],
      rows: [
        [tr("Sud-ouest", "South-west"), fmt(bounds.minLat, precision), fmt(bounds.minLon, precision)],
        [tr("Nord-est", "North-east"), fmt(bounds.maxLat, precision), fmt(bounds.maxLon, precision)],
      ],
    },
  };
}

function zscore(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const zVar = variables.variable;
  if (!zVar || hasError(issues)) return fail(issues);
  const raw = numbers(project, zVar.name);
  const kept: number[] = [];
  let flagged = 0;
  for (const value of raw) {
    if (value === null) continue;
    if (Math.abs(value) > 5) flagged += 1;
    else kept.push(value);
  }
  if (flagged) {
    issues.push({
      level: "warning",
      text: tr(
        `${formatNumber(flagged)} valeur(s) hors de [−5 ; 5] exclue(s) : biologiquement improbables selon l'OMS (« flags »).`,
        `${formatNumber(flagged)} value(s) outside [−5; 5] left out: biologically implausible according to WHO (“flags”).`,
      ),
    });
  }
  const filled = kept.length + flagged;
  const { n, mean, sd } = meanSd(kept);
  if ((filled >= 20 && flagged > filled / 2) || (kept.length >= 20 && (sd > 3 || Math.abs(mean) > 4))) {
    return fail([
      ...issues,
      {
        level: "error",
        text: tr(
          `« ${zVar.name} » ne ressemble pas à un z-score (${kept.length ? `moyenne ${fmt(mean, 2)}, écart-type ${fmt(sd, 2)}` : "toutes les valeurs hors de [−5 ; 5]"}). Choisissez une variable WHZ, HAZ, WAZ… calculée par les moteurs nutrition.`,
          `“${zVar.name}” does not look like a z-score (${kept.length ? `mean ${fmt(mean, 2)}, SD ${fmt(sd, 2)}` : "all values outside [−5; 5]"}). Choose a WHZ, HAZ, WAZ… variable computed by the nutrition engines.`,
        ),
      },
    ]);
  }
  push(issues, tooFew(kept.length, 20), excludedNote(kept.length, raw.length));
  if (hasError(issues)) return fail(issues);
  if (sd < 0.8 || sd > 1.2) {
    issues.push({
      level: "warning",
      text: tr(
        `Écart-type de ${fmt(sd, 2)}, hors de la plage attendue 0,8 – 1,2 (recommandation OMS / SMART) : qualité des mesures ou de l'âge à vérifier.`,
        `Standard deviation of ${fmt(sd, 2)}, outside the expected 0.8 – 1.2 range (WHO / SMART guidance): check the quality of measurements or ages.`,
      ),
    });
  }
  if (n < 50) issues.push({ level: "warning", text: tr("Moins de 50 valeurs : la forme de la courbe est peu fiable.", "Fewer than 50 values: the shape of the curve is unreliable.") });
  const width = 0.5;
  const bins = Array.from({ length: 20 }, (_, position) => {
    const from = -5 + position * width;
    const mid = from + width / 2;
    return { x: mid, label: fmt(mid, 2), observed: 0, expected: n * width * normalPdf(mid) };
  });
  for (const value of kept) bins[Math.min(19, Math.floor((value + 5) / width))].observed += 1;
  const below2 = kept.filter((value) => value < -2).length;
  const below3 = kept.filter((value) => value < -3).length;
  return {
    issues,
    data: { kind: "zscore", bins, mean, sd, n, below2, below3 },
    summary: [
      tr(
        `Moyenne ${fmt(mean, 2)}, écart-type ${fmt(sd, 2)}, n = ${formatNumber(n)}. Sous −2 : ${fmt((below2 / n) * 100)} % ; sous −3 : ${fmt((below3 / n) * 100)} % (référence OMS : 2,3 % et 0,1 %).`,
        `Mean ${fmt(mean, 2)}, SD ${fmt(sd, 2)}, n = ${formatNumber(n)}. Below −2: ${fmt((below2 / n) * 100)}%; below −3: ${fmt((below3 / n) * 100)}% (WHO reference: 2.3% and 0.1%).`,
      ),
    ],
    table: {
      headers: [tr("Classe (centre)", "Class (centre)"), tr("Observé", "Observed"), tr("Attendu (OMS)", "Expected (WHO)")],
      rows: bins.map((bin) => [bin.label, String(bin.observed), fmt(bin.expected)]),
    },
  };
}

const EVENT_YES = new Set(["1", "oui", "yes", "true", "vrai", "o", "y", "deces", "decede", "dead", "event", "evenement", "survenu"]);
const EVENT_NO = new Set(["0", "non", "no", "false", "faux", "n", "vivant", "alive", "censure", "censored"]);

export function eventOf(value: CellValue | null): 0 | 1 | null {
  if (value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value === 1 ? 1 : value === 0 ? 0 : null;
  const text = value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return EVENT_YES.has(text) ? 1 : EVENT_NO.has(text) ? 0 : null;
}

function kaplanMeier(items: Array<{ t: number; e: 0 | 1 }>, group: string): SurvivalCurve {
  const sorted = items.toSorted((a, b) => a.t - b.t || b.e - a.e);
  let atRisk = sorted.length;
  let s = 1;
  let median: number | null = null;
  const steps: SurvivalCurve["steps"] = [{ t: 0, s: 1, atRisk }];
  let index = 0;
  while (index < sorted.length) {
    const t = sorted[index].t;
    let deaths = 0;
    let leaving = 0;
    while (index < sorted.length && sorted[index].t === t) {
      deaths += sorted[index].e;
      leaving += 1;
      index += 1;
    }
    if (deaths) {
      s *= 1 - deaths / atRisk;
      steps.push({ t, s, atRisk });
      if (median === null && s <= 0.5) median = t;
    }
    atRisk -= leaving;
  }
  const last = sorted[sorted.length - 1]?.t ?? 0;
  if (steps[steps.length - 1].t < last) steps.push({ t: last, s, atRisk: 0 });
  return { group, n: items.length, events: items.reduce((sum, item) => sum + item.e, 0), median, steps };
}

function survival(project: Project, block: ReportBlock): ChartComputation {
  const { variables, issues } = resolveSlots(project, block);
  const timeVar = variables.variable;
  const eventVar = variables.variable2;
  if (!timeVar || !eventVar || hasError(issues)) return fail(issues);
  const times = numbers(project, timeVar.name);
  const eventsRaw = cells(project, eventVar.name);
  const groupRaw = variables.variable3 ? labels(project, variables.variable3.name) : null;
  const levels = groupRaw ? topLevels(groupRaw, 6) : null;
  let unreadable = 0;
  let negative = 0;
  const byGroup = new Map<string, Array<{ t: number; e: 0 | 1 }>>();
  let used = 0;
  times.forEach((t, index) => {
    if (t === null || eventsRaw[index] === null) return;
    const e = eventOf(eventsRaw[index]);
    if (e === null) {
      unreadable += 1;
      return;
    }
    if (t < 0) {
      negative += 1;
      return;
    }
    const group = levels ? levels.map(groupRaw![index]) : tr("Ensemble", "All");
    if (group === null) return;
    used += 1;
    const list = byGroup.get(group) ?? [];
    list.push({ t, e });
    byGroup.set(group, list);
  });
  if (unreadable) issues.push({ level: "warning", text: tr(`${formatNumber(unreadable)} valeur(s) d'événement non reconnue(s) (attendu : 1 / 0, oui / non) ignorée(s).`, `${formatNumber(unreadable)} unrecognised event value(s) (expected: 1 / 0, yes / no) ignored.`) });
  if (negative) issues.push({ level: "warning", text: tr(`${formatNumber(negative)} durée(s) négative(s) ignorée(s).`, `${formatNumber(negative)} negative time(s) ignored.`) });
  push(issues, tooFew(used, 5), excludedNote(used, times.length), levels && variables.variable3 ? capped(levels, 6, variables.variable3.name) : null);
  if (hasError(issues)) return fail(issues);
  const curves = (levels ? levels.levels : [tr("Ensemble", "All")]).filter((group) => byGroup.has(group)).map((group) => kaplanMeier(byGroup.get(group)!, group));
  const events = curves.reduce((sum, curve) => sum + curve.events, 0);
  if (!events) return fail([...issues, { level: "error", text: tr("Aucun événement survenu (toutes les valeurs valent 0) : la courbe resterait à 100 %.", "No event occurred (all values are 0): the curve would stay at 100%.") }]);
  const thin = curves.filter((curve) => curve.n < 20).map((curve) => curve.group);
  if (thin.length) issues.push({ level: "warning", text: tr(`Moins de 20 sujets dans : ${thin.join(", ")}. La fin de courbe repose sur très peu de personnes.`, `Fewer than 20 subjects in: ${thin.join(", ")}. The end of the curve rests on very few people.`) });
  return {
    issues,
    data: { kind: "survival", curves },
    summary: curves.map((curve) =>
      tr(
        `${curve.group} : ${formatNumber(curve.events)} événement(s) sur ${formatNumber(curve.n)} ; médiane de survie ${curve.median === null ? "non atteinte" : fmt(curve.median, 2)} ; survie en fin de suivi ${fmt(curve.steps[curve.steps.length - 1].s * 100)} %.`,
        `${curve.group}: ${formatNumber(curve.events)} event(s) out of ${formatNumber(curve.n)}; median survival ${curve.median === null ? "not reached" : fmt(curve.median, 2)}; survival at end of follow-up ${fmt(curve.steps[curve.steps.length - 1].s * 100)}%.`,
      ),
    ),
    table: {
      headers: [tr("Groupe", "Group"), "n", tr("Événements", "Events"), tr("Médiane", "Median"), tr("Survie finale (%)", "Final survival (%)")],
      rows: curves.map((curve) => [curve.group, String(curve.n), String(curve.events), curve.median === null ? tr("non atteinte", "not reached") : fmt(curve.median, 2), fmt(curve.steps[curve.steps.length - 1].s * 100)]),
    },
  };
}

function correlation(project: Project, block: ReportBlock): ChartComputation {
  const issues: ChartIssue[] = [];
  const allowed = new Set(slotOptions(project, "numeric").map((variable) => variable.name));
  const chosen = block.variables ?? [];
  const rejected = chosen.filter((name) => !allowed.has(name));
  if (rejected.length) {
    issues.push({
      level: "warning",
      text: tr(
        `Ignorée(s) (absente, identifiant ou non numérique) : ${rejected.slice(0, 6).join(", ")}.`,
        `Ignored (missing, identifier or not numeric): ${rejected.slice(0, 6).join(", ")}.`,
      ),
    });
  }
  let names = chosen.filter((name) => allowed.has(name));
  if (names.length > MAX_CORRELATION_VARS) {
    issues.push({ level: "warning", text: tr(`Seules les ${MAX_CORRELATION_VARS} premières variables sont gardées (lisibilité).`, `Only the first ${MAX_CORRELATION_VARS} variables are kept (readability).`) });
    names = names.slice(0, MAX_CORRELATION_VARS);
  }
  if (names.length < 2) return fail([...issues, { level: "error", text: tr("Cochez au moins 2 variables numériques.", "Tick at least 2 numeric variables.") }]);
  const columns = names.map((name) => numbers(project, name));
  const matrix = names.map((_, i) =>
    names.map((__, j) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let row = 0; row < columns[i].length; row += 1) {
        const x = columns[i][row];
        const y = columns[j][row];
        if (x !== null && y !== null) {
          xs.push(x);
          ys.push(y);
        }
      }
      if (i === j) return { r: xs.length ? 1 : null, n: xs.length };
      return { r: xs.length >= 10 ? pearson(xs, ys)?.r ?? null : null, n: xs.length };
    }),
  );
  if (matrix.some((row) => row.some((cell) => cell.r === null))) {
    issues.push({ level: "info", text: tr("« — » : moins de 10 paires renseignées ou variable constante, pas de coefficient.", "“—”: fewer than 10 filled pairs or a constant variable, no coefficient.") });
  }
  const pairs: Array<{ a: string; b: string; r: number }> = [];
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const r = matrix[i][j].r;
      if (r !== null) pairs.push({ a: names[i], b: names[j], r });
    }
  }
  const strongest = pairs.toSorted((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 3);
  return {
    issues,
    data: { kind: "correlation", names, matrix },
    summary: [
      ...strongest.map((pair) => tr(`${pair.a} et ${pair.b} : r = ${fmt(pair.r, 2)}.`, `${pair.a} and ${pair.b}: r = ${fmt(pair.r, 2)}.`)),
      tr("Coefficient de Pearson (liens linéaires seulement) ; une corrélation ne prouve pas une cause.", "Pearson coefficient (linear links only); a correlation does not prove a cause."),
    ],
    table: {
      headers: ["", ...names],
      rows: names.map((name, i) => [name, ...matrix[i].map((cell) => (cell.r === null ? "—" : fmt(cell.r, 2)))]),
    },
  };
}
