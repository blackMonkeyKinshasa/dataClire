/**
 * Rapport des données aberrantes pour le terrain : une ligne par problème, avec
 * l'identifiant de la fiche, l'enquêteur, la date, la valeur saisie et quoi vérifier.
 * Sert aux enquêteurs et superviseurs pour corriger la base (Kobo, ODK, registre).
 *
 * Les règles sont rejouées en « Signaler » : une valeur déjà mise en manquant ou une
 * ligne déjà exclue pour l'analyse reste à corriger sur le terrain.
 */
import * as XLSX from "xlsx";
import Papa from "papaparse";
import { ruleForAnomaly } from "@/lib/engine/anomaly-actions";
import { anthroKindFromName } from "@/lib/engine/anthropometry";
import { cellOf, getColumn } from "@/lib/engine/table";
import { applyPipelineToTable } from "@/lib/engine/wrangle";
import { tr } from "@/lib/i18n";
import type { CellValue, CleaningRule, Project } from "@/types";

export interface FieldIssue {
  /** N° de ligne dans le fichier d'origine. */
  row: number;
  id: string;
  agent: string;
  date: string;
  variable: string;
  value: string;
  issue: string;
  check: string;
  ruleId?: string;
}

export interface FieldReportOptions {
  agentVar?: string;
  idVar?: string;
  dateVar?: string;
  /** Règles à inclure (toutes si absent). */
  ruleIds?: Set<string>;
}

const AGENT_PATTERN = /(enqu[eê]t|agent|enumerat|interview|submitted_?by|collect|username|^user$|operat|^ra_|investig)/i;
const DATE_PATTERN = /(^date|_date$|date_|today|submission_?time|^start$|^end$|jour)/i;

export function guessAgentColumn(names: string[]) {
  // « date_enquete », « id_enquete » : pas des enquêteurs.
  const candidates = names.filter((name) => AGENT_PATTERN.test(name) && !DATE_PATTERN.test(name) && !/(^id_|_id$|^nb_|^n_)/i.test(name));
  return candidates.find((name) => !/superv/i.test(name)) ?? candidates[0];
}

export function guessDateColumn(names: string[]) {
  return names.find((name) => DATE_PATTERN.test(name) && !/naiss|birth|dob/i.test(name));
}

export function guessIdColumn(project: Pick<Project, "codebook" | "raw">) {
  const names = project.raw.names;
  const byRole = project.codebook.find((variable) => (variable.role === "ID" || variable.type === "id") && names.includes(variable.name));
  return byRole?.name ?? ["child_id", "id_enfant", "uuid", "instance_id", "id"].find((name) => names.includes(name));
}

/** Ce que l'enquêteur doit vérifier, selon le type de contrôle. */
export function checkHint(rule: CleaningRule | undefined): string {
  if (!rule) return tr("Vérifier la valeur saisie.", "Check the value entered.");
  const kind = anthroKindFromName(rule.targetVar);
  switch (rule.kind) {
    case "required":
      return tr("Champ vide : compléter la réponse.", "Empty field: fill in the answer.");
    case "sentinel":
      return tr("Code spécial (ex. 999) : saisir la vraie valeur ou confirmer « ne sait pas ».", "Special code (e.g. 999): enter the real value or confirm “don't know”.");
    case "range":
      if (kind === "age") return tr("Âge hors cible : vérifier la date de naissance et l'âge. Hors 6–59 mois, l'enfant n'est pas éligible.", "Age out of target: check the birth date and age. Outside 6–59 months the child is not eligible.");
      if (kind) return tr("Mesure impossible : vérifier l'unité (g/kg, mm/cm), la virgule, un chiffre en trop ; re-mesurer si besoin.", "Impossible measure: check the unit (g/kg, mm/cm), the decimal point, an extra digit; measure again if needed.");
      return tr("Valeur hors plage : vérifier la saisie.", "Value out of range: check the entry.");
    case "equals":
    case "consent":
      return tr("Consentement : sans accord, la fiche ne doit contenir aucune donnée. Vérifier la réponse.", "Consent: without agreement the form must hold no data. Check the answer.");
    case "outlier_iqr":
    case "outlier_z":
      return tr("Valeur très inhabituelle : re-mesurer ou confirmer.", "Very unusual value: measure again or confirm.");
    case "duplicate":
      return tr("Identifiant en double : même enfant saisi deux fois, ou mauvais identifiant ?", "Duplicate ID: same child entered twice, or a wrong ID?");
    case "who_flag":
      return tr("Z-score impossible : vérifier poids, taille, âge et sexe (unités kg et cm).", "Impossible z-score: check weight, height, age and sex (units kg and cm).");
    case "repeat_diff":
    case "panel_delta":
      return tr("Écart anormal entre deux visites : vérifier les deux mesures.", "Unusual change between two visits: check both measures.");
    case "date_order":
    case "date_window":
    case "diff_range":
      return tr("Dates incohérentes : vérifier les dates saisies.", "Inconsistent dates: check the dates entered.");
    case "digit_heaping":
      return tr("Valeurs trop souvent arrondies : mesurer au dixième près.", "Values rounded too often: measure to the nearest tenth.");
    default:
      return tr("Réponses incohérentes entre elles : relire la fiche.", "Answers inconsistent with each other: review the form.");
  }
}

function text(value: CellValue | string[] | undefined) {
  if (value === null || value === undefined) return "";
  return String(value);
}

/** Toutes les règles actives rejouées en « Signaler ». */
function flagEverything(rules: CleaningRule[]) {
  return rules.filter((rule) => rule.active).map((rule) => ({ ...rule, action: "flag" as const }));
}

export function buildFieldIssues(project: Project, options: FieldReportOptions): FieldIssue[] {
  const rules = flagEverything(project.rules);
  const rows = applyPipelineToTable(project.raw, { ...project, rules });
  const issues: FieldIssue[] = [];
  const rawColumn = (name: string) => getColumn(project.raw, name);
  for (const row of rows) {
    if (!row._anomalies.length) continue;
    const rawIndex = Number(row._id) - 1;
    for (const message of row._anomalies) {
      const rule = ruleForAnomaly(rules, message);
      if (options.ruleIds && (!rule || !options.ruleIds.has(rule.id))) continue;
      const variable = rule?.targetVar ?? "";
      const source = variable ? rawColumn(variable) : undefined;
      const value = source && rawIndex >= 0 && rawIndex < project.raw.rowCount ? cellOf(source, rawIndex) : row[variable];
      issues.push({
        row: Number(row._id),
        id: options.idVar ? text(row[options.idVar]) : "",
        agent: options.agentVar ? text(row[options.agentVar]) : "",
        date: options.dateVar ? text(row[options.dateVar]).slice(0, 10) : "",
        variable,
        value: text(value),
        issue: message,
        check: checkHint(rule),
        ruleId: rule?.id,
      });
    }
  }
  return issues.sort((a, b) => a.agent.localeCompare(b.agent) || a.id.localeCompare(b.id, undefined, { numeric: true }) || a.row - b.row);
}

/** Types de problèmes présents, pour choisir ce qui part au terrain. */
export function fieldIssueTypes(project: Project) {
  const rules = flagEverything(project.rules);
  const rows = applyPipelineToTable(project.raw, { ...project, rules });
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const message of row._anomalies) {
      const rule = ruleForAnomaly(rules, message);
      if (rule) counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
    }
  }
  return rules.filter((rule) => counts.has(rule.id)).map((rule) => ({ rule, count: counts.get(rule.id) ?? 0 }));
}

export interface AgentSummary {
  agent: string;
  forms: number;
  issues: number;
}

export function summarizeByAgent(issues: FieldIssue[]): AgentSummary[] {
  const byAgent = new Map<string, { forms: Set<number>; issues: number }>();
  for (const issue of issues) {
    const entry = byAgent.get(issue.agent) ?? { forms: new Set<number>(), issues: 0 };
    entry.forms.add(issue.row);
    entry.issues += 1;
    byAgent.set(issue.agent, entry);
  }
  return [...byAgent.entries()]
    .map(([agent, entry]) => ({ agent, forms: entry.forms.size, issues: entry.issues }))
    .sort((a, b) => b.issues - a.issues || a.agent.localeCompare(b.agent));
}

const noAgent = () => tr("(sans enquêteur)", "(no enumerator)");

function headers() {
  return [
    tr("Identifiant", "ID"),
    tr("Enquêteur", "Enumerator"),
    tr("Date", "Date"),
    tr("Variable", "Variable"),
    tr("Valeur saisie", "Value entered"),
    tr("Problème", "Issue"),
    tr("À vérifier", "What to check"),
    tr("Ligne du fichier", "File row"),
    tr("Corrigé (oui/non)", "Fixed (yes/no)"),
  ];
}

function issueRow(issue: FieldIssue) {
  return [issue.id, issue.agent || noAgent(), issue.date, issue.variable, issue.value, issue.issue, issue.check, issue.row, ""];
}

/** Nom de feuille Excel valide et unique (31 caractères, sans []:*?/\). */
export function sheetName(name: string, used: Set<string>) {
  const base = (name.replace(/[[\]:*?/\\]/g, " ").trim() || "?").slice(0, 28);
  let candidate = base;
  for (let index = 2; used.has(candidate.toLowerCase()); index += 1) candidate = `${base.slice(0, 26)}~${index}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

export function fieldReportXlsx(issues: FieldIssue[], projectName: string) {
  const book = XLSX.utils.book_new();
  const used = new Set<string>();
  const summary = summarizeByAgent(issues);
  const head = [
    [tr(`Données à vérifier sur le terrain — ${projectName}`, `Data to check in the field — ${projectName}`)],
    [tr(`${issues.length} problème(s) sur ${new Set(issues.map((issue) => issue.row)).size} fiche(s)`, `${issues.length} issue(s) on ${new Set(issues.map((issue) => issue.row)).size} form(s)`)],
    [],
    [tr("Enquêteur", "Enumerator"), tr("Fiches à revoir", "Forms to review"), tr("Problèmes", "Issues")],
    ...summary.map((item) => [item.agent || noAgent(), item.forms, item.issues]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(head);
  summarySheet["!cols"] = [{ wch: 32 }, { wch: 16 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(book, summarySheet, sheetName(tr("Synthèse", "Summary"), used));
  const widths = [{ wch: 16 }, { wch: 18 }, { wch: 11 }, { wch: 16 }, { wch: 14 }, { wch: 48 }, { wch: 60 }, { wch: 10 }, { wch: 14 }];
  for (const item of summary) {
    const rows = issues.filter((issue) => issue.agent === item.agent).map(issueRow);
    const sheet = XLSX.utils.aoa_to_sheet([headers(), ...rows]);
    sheet["!cols"] = widths;
    sheet["!autofilter"] = { ref: `A1:I${rows.length + 1}` };
    XLSX.utils.book_append_sheet(book, sheet, sheetName(item.agent || noAgent(), used));
  }
  const buffer = XLSX.write(book, { bookType: "xlsx", type: "array" });
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function fieldReportCsv(issues: FieldIssue[]) {
  return Papa.unparse([headers(), ...issues.map(issueRow)], { escapeFormulae: true });
}
