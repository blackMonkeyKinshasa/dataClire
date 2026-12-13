import { nutritionPrevalence } from "@/lib/engine/report-doc";
import { completeness, describeNumeric, frequencyTable } from "@/lib/engine/stats";
import { cleanRowCount } from "@/lib/engine/result";
import { formatNumber, tr } from "@/lib/i18n";
import { uid } from "@/lib/utils";
import type { Project, ReportBlock, ReportKpi, ReportKpiKind } from "@/types";

/** Indicateurs calculés sur tout le jeu, sans variable à choisir. */
export const DATASET_KPI_KINDS = [
  "n",
  "p",
  "clean",
  "flagged",
  "anomalies",
  "rules",
  "completeness",
  "derived",
  "patches",
] as const satisfies readonly ReportKpiKind[];

/** Prévalences OMS / CMAM : seulement si une variable « statut CMAM » existe. */
export const NUTRITION_KPI_KINDS = ["classified", "gam", "mas", "mam"] as const satisfies readonly ReportKpiKind[];

/** Indicateurs portant sur une variable choisie. */
export const VARIABLE_KPI_KINDS = ["mean", "median", "share", "filled"] as const satisfies readonly ReportKpiKind[];

const DEFAULT_KINDS: ReportKpiKind[] = ["n", "p", "clean", "rules"];

export function kpiKindLabel(kind: ReportKpiKind) {
  const labels: Record<ReportKpiKind, string> = {
    n: tr("Observations (N)", "Records (N)"),
    p: tr("Variables (P)", "Variables (P)"),
    clean: tr("Lignes sans anomalie (%)", "Rows without issues (%)"),
    flagged: tr("Lignes avec anomalie", "Rows with issues"),
    anomalies: tr("Anomalies détectées", "Issues found"),
    rules: tr("Règles actives", "Active rules"),
    completeness: tr("Complétude moyenne (%)", "Average completeness (%)"),
    derived: tr("Variables calculées", "Computed variables"),
    patches: tr("Corrections manuelles", "Manual corrections"),
    classified: tr("Enfants classés (OMS / CMAM)", "Children classified (WHO / CMAM)"),
    gam: tr("Malnutrition aiguë globale – MAG (%)", "Global acute malnutrition – GAM (%)"),
    mas: tr("Malnutrition aiguë sévère – MAS (%)", "Severe acute malnutrition – SAM (%)"),
    mam: tr("Malnutrition aiguë modérée – MAM (%)", "Moderate acute malnutrition – MAM (%)"),
    mean: tr("Moyenne", "Mean"),
    median: tr("Médiane", "Median"),
    share: tr("Part d'une réponse (%)", "Share of an answer (%)"),
    filled: tr("Valeurs renseignées", "Filled values"),
  };
  return labels[kind];
}

export function isVariableKpi(kind: ReportKpiKind) {
  return (VARIABLE_KPI_KINDS as readonly ReportKpiKind[]).includes(kind);
}

export function newKpi(kind: ReportKpiKind, variable?: string, value?: string): ReportKpi {
  return { id: uid("kpi"), kind, ...(variable ? { variable } : {}), ...(value !== undefined ? { value } : {}) };
}

/** Les indicateurs du bloc ; un bloc jamais réglé garde le choix historique (N, P, qualité, règles). */
export function blockKpis(block: ReportBlock): ReportKpi[] {
  return block.kpis ?? DEFAULT_KINDS.map((kind) => ({ id: `default_${kind}`, kind }));
}

function variableLabel(project: Project, name: string) {
  const label = project.codebook.find((variable) => variable.name === name)?.label;
  return label && label !== name ? label : name;
}

/** Libellés courts dans la grille (le sélecteur garde les libellés complets). */
const SHORT_LABEL: Partial<Record<ReportKpiKind, () => string>> = {
  classified: () => tr("Enfants classés", "Children classified"),
  gam: () => tr("MAG (%)", "GAM (%)"),
  mas: () => tr("MAS (%)", "SAM (%)"),
  mam: () => tr("MAM (%)", "MAM (%)"),
};

/** Libellé affiché : celui de l'utilisateur, sinon un libellé lisible (« Moyenne — Poids (kg) »). */
export function kpiLabel(project: Project, kpi: ReportKpi) {
  if (kpi.label?.trim()) return kpi.label.trim();
  if (!isVariableKpi(kpi.kind)) return SHORT_LABEL[kpi.kind]?.() ?? kpiKindLabel(kpi.kind);
  const variable = kpi.variable ? variableLabel(project, kpi.variable) : "?";
  if (kpi.kind === "share") return `${variable} = « ${kpi.value ?? ""} » (%)`;
  return `${kpiKindLabel(kpi.kind)} — ${variable}`;
}

const pct = (part: number, total: number) => (total ? formatNumber((part / total) * 100, { maximumFractionDigits: 1 }) : "0");
const num = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined || Number.isNaN(value) ? "—" : formatNumber(value, { maximumFractionDigits: digits });

/**
 * Valeur affichée d'un indicateur (texte). « — » quand il ne peut pas être calculé
 * (variable retirée, pas de statut CMAM…) : le rapport ne casse jamais.
 */
export function kpiValue(project: Project, kpi: ReportKpi): string {
  const table = project.clean.table;
  const rows = table.rowCount;
  switch (kpi.kind) {
    case "n":
      return num(rows, 0);
    case "p":
      return num(project.codebook.length, 0);
    case "clean":
      return `${pct(cleanRowCount(project.clean), rows)} %`;
    case "flagged":
      return num(rows - cleanRowCount(project.clean), 0);
    case "anomalies":
      return num(project.clean.anomalyTotal, 0);
    case "rules":
      return num(project.rules.filter((rule) => rule.active).length, 0);
    case "completeness": {
      if (!project.codebook.length) return "—";
      const total = project.codebook.reduce((sum, variable) => sum + completeness(table, variable), 0);
      return `${num(total / project.codebook.length)} %`;
    }
    case "derived":
      return num((project.derived ?? []).length, 0);
    case "patches":
      return num((project.patches ?? []).length, 0);
    case "classified":
    case "gam":
    case "mas":
    case "mam": {
      const prevalence = nutritionPrevalence(project);
      if (!prevalence) return "—";
      if (kpi.kind === "classified") return num(prevalence.classified, 0);
      const value = kpi.kind === "gam" ? prevalence.gamPct : kpi.kind === "mas" ? prevalence.masPct : prevalence.mamPct;
      return `${num(value)} %`;
    }
  }
  const variable = kpi.variable && project.codebook.find((item) => item.name === kpi.variable);
  if (!variable) return "—";
  if (kpi.kind === "filled") return num(describeFilled(project, variable.name), 0);
  if (kpi.kind === "share") {
    const counts = frequencyTable(table, variable.name, Number.MAX_SAFE_INTEGER);
    const answered = counts.filter((item) => item.label !== "Manquant").reduce((sum, item) => sum + item.count, 0);
    const hit = counts.find((item) => item.label === String(kpi.value ?? ""))?.count ?? 0;
    return answered ? `${pct(hit, answered)} %` : "—";
  }
  const stats = describeNumeric(table, variable.name);
  if (!stats.n) return "—";
  return num(kpi.kind === "mean" ? stats.mean : stats.median, 2);
}

function describeFilled(project: Project, name: string) {
  return frequencyTable(project.clean.table, name, Number.MAX_SAFE_INTEGER)
    .filter((item) => item.label !== "Manquant")
    .reduce((sum, item) => sum + item.count, 0);
}

/** Les lignes [libellé, valeur] du bloc, telles que l'écran, l'aperçu et les exports les montrent. */
export function kpiRows(project: Project, block: ReportBlock): Array<[string, string]> {
  return blockKpis(block).map((kpi) => [kpiLabel(project, kpi), kpiValue(project, kpi)]);
}
