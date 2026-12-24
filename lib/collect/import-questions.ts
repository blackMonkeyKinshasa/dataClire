/**
 * Import de questions dans un brouillon de questionnaire.
 *
 * Sources acceptées, toutes ramenées au même modèle (`Question`) puis
 * modifiables dans l'éditeur comme une question saisie à la main :
 * - XLSForm (ODK, KoboToolbox, SurveyCTO…) : feuilles `survey` et `choices` ;
 * - liste de questions simple (CSV ou Excel) : une ligne par question, choix
 *   « 1=Oui;2=Non » dans une colonne (modèle téléchargeable) ;
 * - un jeu de données (CSV, Excel) : une question par colonne, types déduits ;
 * - le dictionnaire des variables (codebook) d'un projet ;
 * - un autre questionnaire DataClira.
 *
 * Rien n'est exécuté : les expressions XLSForm (contraintes, conditions) ne sont
 * reprises que dans leurs formes simples, le reste est signalé pour être refait.
 */
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { matrixToTable } from "@/lib/engine/parse";
import { tr } from "@/lib/i18n";
import { readTextFile } from "@/lib/text-encoding";
import {
  META_COLUMNS,
  suggestName,
  type Choice,
  type Condition,
  type ConditionOp,
  type Question,
  type QuestionType,
  type SurveyForm,
} from "@/lib/collect/form";
import type { CodebookVariable } from "@/types";

export type ImportSource = "xlsform" | "list" | "dataset" | "codebook" | "survey";

export interface ImportResult {
  source: ImportSource;
  questions: Question[];
  /** Ce qui n'a pas pu être repris tel quel (à refaire dans l'éditeur). */
  warnings: string[];
}

export interface Sheet {
  name: string;
  rows: unknown[][];
}

export const MAX_IMPORT_QUESTIONS = 1000;
/** Lignes lues pour déduire les types d'un jeu de données : largement assez. */
const DATASET_SAMPLE_ROWS = 5000;
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

const NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function newId() {
  return Math.random().toString(36).slice(2, 12);
}

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  return String(value).trim();
}

/** En-tête comparable : « Label::Français (fr) » → « label::francais_(fr) ». */
function key(value: unknown): string {
  return text(value)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function isBlank(line: unknown[]) {
  return line.every((value) => text(value) === "");
}

/** Lignes d'une feuille en objets à clés normalisées ; `line` = numéro de ligne dans le fichier. */
function records(rows: unknown[][]) {
  const [header = [], ...body] = rows;
  const headers = header.map(key);
  const list: Array<{
    line: number;
    get: (column: string | undefined) => string;
  }> = [];
  body.forEach((values, index) => {
    if (!Array.isArray(values) || isBlank(values)) return;
    list.push({
      line: index + 2,
      get: (column) => {
        if (!column) return "";
        const at = headers.indexOf(column);
        return at < 0 ? "" : text(values[at]);
      },
    });
  });
  return { headers, list };
}

/** Première colonne présente parmi les alias ; pour les libellés traduits, le français d'abord. */
function column(headers: string[], aliases: string[]): string | undefined {
  for (const alias of aliases) if (headers.includes(alias)) return alias;
  for (const alias of aliases) {
    const translated = headers.filter((header) => header.startsWith(`${alias}::`) || header.startsWith(`${alias}:`));
    if (translated.length) return translated.find((header) => /fr|francais|french/.test(header)) ?? translated[0];
  }
  return undefined;
}

const ALIASES = {
  type: ["type"],
  name: ["name", "nom", "variable", "nom_variable", "code"],
  label: ["label", "question", "libelle", "intitule", "texte"],
  hint: ["hint", "aide", "consigne", "indication"],
  required: ["required", "obligatoire", "requis"],
  choices: ["choices", "choix", "modalites", "reponses", "options"],
  min: ["min", "minimum"],
  max: ["max", "maximum"],
  unit: ["unit", "unite"],
  constraint: ["constraint", "contrainte"],
  relevant: ["relevant", "condition", "afficher_si"],
  parameters: ["parameters", "parametres"],
  appearance: ["appearance", "apparence"],
  listName: ["list_name", "liste", "list"],
};

/** Types XLSForm et alias français → type DataClira. `null` : ligne sans question (groupe, métadonnée). */
const TYPE_ALIASES: Record<string, QuestionType> = {
  text: "text",
  string: "text",
  texte: "text",
  integer: "integer",
  int: "integer",
  entier: "integer",
  nombre_entier: "integer",
  decimal: "decimal",
  number: "decimal",
  numeric: "decimal",
  nombre: "decimal",
  nombre_decimal: "decimal",
  select_one: "select_one",
  choix_unique: "select_one",
  select_multiple: "select_multiple",
  choix_multiple: "select_multiple",
  choix_multiples: "select_multiple",
  date: "date",
  geopoint: "geopoint",
  gps: "geopoint",
  position: "geopoint",
  note: "note",
  // Fichiers joints (ADR 0034). « image » : photo, ou signature / dessin / annotation selon l'apparence.
  image: "photo",
  photo: "photo",
  signature: "signature",
  dessin: "drawing",
  drawing: "drawing",
  annotate: "annotate",
  audio: "audio",
  son: "audio",
  enregistrement: "audio",
  video: "video",
  file: "file",
  fichier: "file",
};

/** Lignes XLSForm qui ne sont pas des questions à poser : ignorées sans bruit. */
const SILENT = new Set([
  "start",
  "end",
  "today",
  "deviceid",
  "subscriberid",
  "simserial",
  "phonenumber",
  "username",
  "email",
  "audit",
  "start-geopoint",
  "start_geopoint",
  "end_group",
  "end_repeat",
  "background_audio",
]);

function parseChoicesCell(raw: string): Choice[] {
  const items = raw
    .split(/[;|\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const coded = items.every((item) => /^[^=]+=.+$/.test(item));
  return items.map((item, index) => {
    if (coded) {
      const at = item.indexOf("=");
      return {
        value: item.slice(0, at).trim(),
        label: item.slice(at + 1).trim(),
      };
    }
    return { value: String(index + 1), label: item };
  });
}

function parseNumber(raw: string): number | undefined {
  if (!raw) return undefined;
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) ? value : undefined;
}

const LITERAL = String.raw`(?:'([^']*)'|"([^"]*)"|date\(\s*'([^']*)'\s*\)|(-?\d+(?:\.\d+)?))`;
const BOUND_RE = new RegExp(String.raw`^\.\s*(>=|>|<=|<)\s*${LITERAL}$`);

/** Contrainte XLSForm « . >= 0 and . <= 120 » → bornes. `complete` : toute l'expression a été comprise. */
export function boundsFromConstraint(expression: string, type: QuestionType): { min?: number | string; max?: number | string; complete: boolean } {
  const result: {
    min?: number | string;
    max?: number | string;
    complete: boolean;
  } = { complete: true };
  const expr = expression.trim();
  if (!expr) return result;
  if (/\bor\b|not\s*\(/i.test(expr)) return { complete: false };
  for (const part of expr.split(/\s+and\s+/i)) {
    const match = BOUND_RE.exec(part.trim());
    if (!match) {
      result.complete = false;
      continue;
    }
    const [, op, single, double, dateValue, numberValue] = match;
    let value: number | string | undefined;
    if (type === "date") value = dateValue ?? single ?? double;
    else if (numberValue !== undefined) value = Number(numberValue);
    if (value === undefined || (type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(String(value)))) {
      result.complete = false;
      continue;
    }
    // « > 0 » sur un entier : le premier entier permis est 1.
    if (typeof value === "number" && type === "integer" && (op === ">" || op === "<")) value += op === ">" ? 1 : -1;
    if (op === ">=" || op === ">") result.min = value;
    else result.max = value;
  }
  return result;
}

const REF = String.raw`\$\{([A-Za-z_][\w.-]*)\}`;
const COMPARE_RE = new RegExp(String.raw`^${REF}\s*(!=|>=|<=|=|>|<)\s*${LITERAL}$`);
const SELECTED_RE = new RegExp(String.raw`^selected\(\s*${REF}\s*,\s*(?:'([^']*)'|"([^"]*)")\s*\)$`);
const LENGTH_RE = new RegExp(String.raw`^string-length\(\s*${REF}\s*\)\s*>\s*0$`);
const OPS: Record<string, ConditionOp> = {
  "=": "eq",
  "!=": "neq",
  ">": "gt",
  ">=": "gte",
  "<": "lt",
  "<=": "lte",
};

/** Condition d'affichage XLSForm → conditions DataClira (toutes doivent être vraies), ou `null` si hors de portée. */
export function conditionsFromRelevant(expression: string): Condition[] | null {
  let expr = expression.trim();
  if (!expr) return [];
  while (expr.startsWith("(") && expr.endsWith(")") && !expr.slice(1, -1).includes("(")) expr = expr.slice(1, -1).trim();
  if (/\bor\b|not\s*\(/i.test(expr)) return null;
  const conditions: Condition[] = [];
  for (const raw of expr.split(/\s+and\s+/i)) {
    const part = raw
      .trim()
      .replace(/^\((.*)\)$/, "$1")
      .trim();
    const selected = SELECTED_RE.exec(part);
    if (selected) {
      conditions.push({
        question: selected[1],
        op: "selected",
        value: selected[2] ?? selected[3],
      });
      continue;
    }
    const length = LENGTH_RE.exec(part);
    if (length) {
      conditions.push({ question: length[1], op: "answered" });
      continue;
    }
    const compare = COMPARE_RE.exec(part);
    if (!compare) return null;
    const [, question, op, single, double, dateValue, numberValue] = compare;
    const value = single ?? double ?? dateValue ?? numberValue ?? "";
    if (value === "" && op === "!=") conditions.push({ question, op: "answered" });
    else if (value === "") return null;
    else conditions.push({ question, op: OPS[op], value });
  }
  return conditions;
}

function isYes(raw: string) {
  return /^(yes|true|true\(\)|1|oui|y|o|x)$/i.test(raw.trim());
}

interface Draft {
  question: Question;
  originalName: string;
  relevant: string;
  line: number;
}

/**
 * Une feuille « une ligne = une question » (XLSForm `survey`, ou liste simple)
 * → questions. `lists` : modalités de la feuille `choices` (XLSForm).
 */
function questionsFromSheet(rows: unknown[][], lists: Map<string, Choice[]> | null, sheetLabel: string): { questions: Question[]; warnings: string[] } {
  const { headers, list } = records(rows);
  const col = Object.fromEntries(Object.entries(ALIASES).map(([field, aliases]) => [field, column(headers, aliases)])) as Record<
    keyof typeof ALIASES,
    string | undefined
  >;
  const warnings: string[] = [];
  const drafts: Draft[] = [];
  const taken: string[] = [];
  const renamed = new Map<string, string>();
  let flattenedGroups = false;
  let repeatDepth = 0;

  for (const row of list) {
    const where = tr(`${sheetLabel}, ligne ${row.line}`, `${sheetLabel}, row ${row.line}`);
    const rawType = row
      .get(col.type)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
    const whole = rawType.replace(/[\s-]+/g, "_");
    const [head = "", ...words] = rawType.split(" ");
    // « choix unique », « nombre entier » : l'alias tient en plusieurs mots, sans liste.
    const typeKey = TYPE_ALIASES[whole] ? whole : head.replace(/-/g, "_");
    const rest = TYPE_ALIASES[whole] ? [] : words;
    const originalName = row.get(col.name);
    const label = row.get(col.label);

    if (typeKey === "begin_group" || rawType.startsWith("begin group")) {
      flattenedGroups = true;
      if (row.get(col.relevant))
        warnings.push(
          tr(
            `${where} : la condition du groupe « ${originalName} » n'est pas reprise (les groupes sont aplatis).`,
            `${where}: the condition of group “${originalName}” is not kept (groups are flattened).`,
          ),
        );
      continue;
    }
    if (typeKey === "begin_repeat" || rawType.startsWith("begin repeat")) {
      repeatDepth += 1;
      warnings.push(
        tr(
          `${where} : la répétition « ${originalName} » est importée comme une suite de questions posées une seule fois.`,
          `${where}: repeat “${originalName}” is imported as questions asked once.`,
        ),
      );
      continue;
    }
    if (typeKey === "end_repeat" || rawType.startsWith("end repeat")) {
      repeatDepth = Math.max(0, repeatDepth - 1);
      continue;
    }
    if (typeKey === "end_group" || rawType.startsWith("end group") || SILENT.has(typeKey)) continue;

    let type: QuestionType | undefined = TYPE_ALIASES[typeKey];
    const listName = rest.filter((word) => word !== "or_other").join(" ");
    if (!rawType) {
      if (!label && !originalName) continue;
      type = row.get(col.choices) ? "select_one" : "text";
    }
    if (typeKey === "range") type = "decimal";
    if (type === "photo" && typeKey === "image") {
      const appearance = row.get(col.appearance).toLowerCase();
      if (/\bsignature\b/.test(appearance)) type = "signature";
      else if (/\bdraw\b/.test(appearance)) type = "drawing";
      else if (/\bannotate\b/.test(appearance)) type = "annotate";
    }
    if (typeKey === "datetime" || typeKey === "time" || typeKey === "barcode") {
      type = "text";
      warnings.push(tr(`${where} : type « ${typeKey} » importé comme texte libre.`, `${where}: type “${typeKey}” imported as free text.`));
    }
    if (!type) {
      warnings.push(
        typeKey === "calculate"
          ? tr(
              `${where} : calcul « ${originalName} » ignoré (à refaire dans l'analyse).`,
              `${where}: calculation “${originalName}” skipped (redo it in the analysis).`,
            )
          : tr(`${where} : type « ${rawType} » non pris en charge, ligne ignorée.`, `${where}: type “${rawType}” not supported, row skipped.`),
      );
      continue;
    }
    if (rest.includes("or_other"))
      warnings.push(tr(`${where} : l'option « Autre » (or_other) n'est pas reprise.`, `${where}: the “Other” option (or_other) is not kept.`));

    let name = originalName;
    if (!NAME_RE.test(name) || taken.some((other) => other.toLowerCase() === name.toLowerCase()) || (META_COLUMNS as readonly string[]).includes(name)) {
      name = suggestName(originalName || label || type, taken);
      if (originalName && originalName !== name) renamed.set(originalName, name);
    }
    taken.push(name);

    const question: Question = {
      id: newId(),
      name,
      label: label || originalName || name,
      type,
      required: type === "note" ? false : col.required ? isYes(row.get(col.required)) : true,
    };
    const hint = row.get(col.hint);
    if (hint) question.hint = hint;
    const unit = row.get(col.unit);
    if (unit && (type === "integer" || type === "decimal")) question.unit = unit;

    if (type === "select_one" || type === "select_multiple") {
      const inline = row.get(col.choices);
      if (inline) question.choices = parseChoicesCell(inline);
      else if (lists && listName) {
        const choices = lists.get(listName);
        if (choices) question.choices = choices.map((choice) => ({ ...choice }));
        else
          warnings.push(
            tr(`${where} : liste de choix « ${listName} » introuvable, réponses à saisir.`, `${where}: choice list “${listName}” not found, add the answers.`),
          );
      } else
        warnings.push(
          tr(`${where} : « ${question.label} » n'a pas de réponses proposées, à compléter.`, `${where}: “${question.label}” has no answer choices, add them.`),
        );
      question.choices ??= [];
    }

    if (type === "integer" || type === "decimal" || type === "date") {
      const min = type === "date" ? row.get(col.min) || undefined : parseNumber(row.get(col.min));
      const max = type === "date" ? row.get(col.max) || undefined : parseNumber(row.get(col.max));
      if (min !== undefined) question.min = min;
      if (max !== undefined) question.max = max;
      if (typeKey === "range") {
        const params = row.get(col.parameters);
        const start = /start\s*=\s*(-?\d+(?:\.\d+)?)/.exec(params);
        const end = /end\s*=\s*(-?\d+(?:\.\d+)?)/.exec(params);
        if (start) question.min = Number(start[1]);
        if (end) question.max = Number(end[1]);
      }
      const constraint = row.get(col.constraint);
      if (constraint) {
        const bounds = boundsFromConstraint(constraint, type);
        if (bounds.min !== undefined) question.min = bounds.min;
        if (bounds.max !== undefined) question.max = bounds.max;
        if (!bounds.complete)
          warnings.push(tr(`${where} : contrainte « ${constraint} » reprise en partie seulement.`, `${where}: constraint “${constraint}” only partly kept.`));
      }
    } else if (row.get(col.constraint)) {
      warnings.push(tr(`${where} : contrainte « ${row.get(col.constraint)} » non reprise.`, `${where}: constraint “${row.get(col.constraint)}” not kept.`));
    }

    drafts.push({
      question,
      originalName,
      relevant: row.get(col.relevant),
      line: row.line,
    });
    if (drafts.length >= MAX_IMPORT_QUESTIONS) {
      warnings.push(tr(`Import limité aux ${MAX_IMPORT_QUESTIONS} premières questions.`, `Import limited to the first ${MAX_IMPORT_QUESTIONS} questions.`));
      break;
    }
  }

  // Conditions : après coup, quand tous les noms (éventuellement corrigés) sont connus.
  const earlier = new Set<string>();
  for (const draft of drafts) {
    if (draft.relevant) {
      const conditions = conditionsFromRelevant(draft.relevant);
      const mapped = conditions?.map((condition) => ({
        ...condition,
        question: renamed.get(condition.question) ?? condition.question,
      }));
      if (mapped && mapped.every((condition) => earlier.has(condition.question))) {
        if (mapped.length) draft.question.relevant = mapped;
      } else {
        const where = tr(`${sheetLabel}, ligne ${draft.line}`, `${sheetLabel}, row ${draft.line}`);
        warnings.push(
          tr(
            `${where} : condition d'affichage « ${draft.relevant} » à refaire (forme non reprise).`,
            `${where}: display condition “${draft.relevant}” to redo (form not supported).`,
          ),
        );
      }
    }
    earlier.add(draft.question.name);
  }

  if (flattenedGroups)
    warnings.unshift(
      tr(
        "Les groupes de questions sont aplatis : les questions se suivent dans l'ordre du fichier.",
        "Question groups are flattened: questions follow the file order.",
      ),
    );
  if (renamed.size)
    warnings.push(
      tr(
        `Noms de variables corrigés : ${[...renamed].map(([from, to]) => `${from} → ${to}`).join(", ")}.`,
        `Variable names fixed: ${[...renamed].map(([from, to]) => `${from} → ${to}`).join(", ")}.`,
      ),
    );
  return { questions: drafts.map((draft) => draft.question), warnings };
}

function choiceLists(rows: unknown[][]): Map<string, Choice[]> {
  const { headers, list } = records(rows);
  const listCol = column(headers, ALIASES.listName);
  const nameCol = column(headers, ["name", "value", "valeur", "code"]);
  const labelCol = column(headers, ALIASES.label);
  const lists = new Map<string, Choice[]>();
  for (const row of list) {
    const listName = row.get(listCol).toLowerCase();
    const value = row.get(nameCol);
    if (!listName || !value) continue;
    const choices = lists.get(listName) ?? [];
    choices.push({ value, label: row.get(labelCol) || value });
    lists.set(listName, choices);
  }
  return lists;
}

/** Une feuille est-elle une liste de questions (et non des données) ? */
function isQuestionList(rows: unknown[][]): boolean {
  const headers = (rows[0] ?? []).map(key);
  const hasLabel = !!column(headers, ALIASES.label);
  const hasType = headers.includes("type");
  const hasChoices = !!column(headers, ALIASES.choices);
  return hasLabel && (hasType || hasChoices);
}

/** Un jeu de données : une question par colonne, type et modalités déduits des valeurs. */
export function questionsFromDataset(rows: unknown[][]): ImportResult {
  const [headers = [], ...rest] = rows;
  const body = rest.filter((line) => Array.isArray(line) && !isBlank(line)).slice(0, DATASET_SAMPLE_ROWS);
  const table = matrixToTable(headers, body);
  const codebook = inferCodebookFromTable(table, { childRanges: false });
  const integers = new Set<string>();
  table.names.forEach((name, index) => {
    const numbers = body
      .map((line) => line[index])
      .filter((value) => text(value) !== "")
      .map((value) => Number(String(value).replace(",", ".")));
    if (numbers.length && numbers.every((value) => Number.isInteger(value))) integers.add(name);
  });
  const result = questionsFromCodebook(codebook, integers);
  return {
    ...result,
    source: "dataset",
    warnings: [
      tr(
        "Questions déduites des colonnes du fichier : vérifiez le texte de chaque question et les réponses proposées.",
        "Questions inferred from the file's columns: check each question's text and answer choices.",
      ),
      ...result.warnings,
    ],
  };
}

/** Dictionnaire des variables d'un projet → questions (une par variable). */
export function questionsFromCodebook(codebook: CodebookVariable[], integers?: Set<string>): ImportResult {
  const taken: string[] = [];
  const questions: Question[] = [];
  const warnings: string[] = [];
  for (const variable of codebook) {
    if (variable.name.startsWith("_") || (META_COLUMNS as readonly string[]).includes(variable.name)) continue;
    const name =
      NAME_RE.test(variable.name) && !taken.some((other) => other.toLowerCase() === variable.name.toLowerCase())
        ? variable.name
        : suggestName(variable.label || variable.name, taken);
    taken.push(name);
    const question: Question = {
      id: newId(),
      name,
      label: variable.label?.trim() || variable.name,
      type: "text",
      required: true,
      role: variable.role,
    };
    const categories = (variable.categories ?? []).map(String).filter((category) => category.trim() !== "");
    switch (variable.type) {
      case "numeric":
        question.type = integers?.has(variable.name) ? "integer" : "decimal";
        if (typeof variable.min === "number") question.min = variable.min;
        if (typeof variable.max === "number") question.max = variable.max;
        break;
      case "categorical":
      case "binary":
        if (categories.length) {
          question.type = "select_one";
          question.choices = categories.map((category) => ({
            value: category,
            label: category,
          }));
        } else {
          warnings.push(
            tr(`« ${question.label} » : aucune modalité connue, importée comme texte.`, `“${question.label}”: no known category, imported as text.`),
          );
        }
        break;
      case "date":
        question.type = "date";
        break;
      default:
        question.type = "text";
    }
    questions.push(question);
    if (questions.length >= MAX_IMPORT_QUESTIONS) break;
  }
  return { source: "codebook", questions, warnings };
}

/** Questions d'un autre questionnaire (copie indépendante, nouveaux identifiants). */
export function questionsFromSurvey(form: SurveyForm): ImportResult {
  const questions = form.questions.map((question) => {
    const copy = structuredClone(question);
    copy.id = newId();
    return copy;
  });
  return { source: "survey", questions, warnings: [] };
}

/**
 * Feuilles lues dans un fichier → questions. XLSForm si une feuille `survey`
 * existe, liste de questions si les colonnes le disent, sinon jeu de données.
 */
export function questionsFromSheets(sheets: Sheet[]): ImportResult {
  const survey = sheets.find((sheet) => key(sheet.name) === "survey");
  if (survey) {
    const choices = sheets.find((sheet) => key(sheet.name) === "choices");
    const parsed = questionsFromSheet(survey.rows, choices ? choiceLists(choices.rows) : new Map(), "survey");
    return { source: "xlsform", ...parsed };
  }
  const first = sheets.find((sheet) => sheet.rows.some((line) => Array.isArray(line) && !isBlank(line)));
  if (!first)
    return {
      source: "list",
      questions: [],
      warnings: [tr("Le fichier est vide.", "The file is empty.")],
    };
  if (isQuestionList(first.rows)) {
    const choices = sheets.find((sheet) => key(sheet.name) === "choices" || key(sheet.name) === "choix");
    return {
      source: "list",
      ...questionsFromSheet(first.rows, choices ? choiceLists(choices.rows) : null, first.name),
    };
  }
  return questionsFromDataset(first.rows);
}

/** Lit toutes les feuilles d'un fichier CSV / TSV / Excel / ODS (valeurs seulement, sans formules). */
export async function readSheets(file: File, maxRows = DATASET_SAMPLE_ROWS): Promise<Sheet[]> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error(tr("Fichier trop lourd (20 Mo au plus).", "File too large (20 MB max)."));
  const lower = file.name.toLowerCase();
  if (/\.(csv|tsv|txt)$/.test(lower) || file.type.includes("csv")) {
    // Encodage reconnu : un CSV d'Excel en Windows-1252 garde ses accents et apostrophes.
    const parsed = Papa.parse<string[]>(await readTextFile(file), {
      skipEmptyLines: "greedy",
    });
    return [{ name: file.name.replace(/\.[^.]+$/, ""), rows: parsed.data }];
  }
  const workbook = XLSX.read(await file.arrayBuffer(), {
    type: "array",
    cellDates: true,
    sheetRows: maxRows + 1,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
  });
  return workbook.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
      header: 1,
      raw: true,
      defval: null,
    }),
  }));
}

/**
 * Ajoute (ou substitue) les questions importées au brouillon. Les noms déjà pris
 * reçoivent un suffixe, et les conditions entre questions importées suivent.
 */
export function mergeImported(current: SurveyForm, incoming: Question[], mode: "append" | "replace"): { form: SurveyForm; renamed: number } {
  const taken = mode === "append" ? current.questions.map((question) => question.name) : [];
  const renames = new Map<string, string>();
  const added = incoming.map((question) => {
    const clash = taken.some((other) => other.toLowerCase() === question.name.toLowerCase());
    const name = clash ? suggestName(question.name, taken) : question.name;
    if (name !== question.name) renames.set(question.name, name);
    taken.push(name);
    return { ...question, name };
  });
  for (const question of added) {
    if (question.relevant)
      question.relevant = question.relevant.map((condition) => ({
        ...condition,
        question: renames.get(condition.question) ?? condition.question,
      }));
  }
  return {
    form: {
      questions: mode === "append" ? [...current.questions, ...added] : added,
    },
    renamed: renames.size,
  };
}

/** Modèle CSV de liste de questions (téléchargeable depuis la fenêtre d'import). */
export function questionTemplateCsv(): string {
  const rows = [
    ["name", "label", "type", "required", "choices", "min", "max", "unit", "hint", "relevant"],
    ["nom_menage", "Nom du chef de ménage", "texte", "oui", "", "", "", "", "", ""],
    ["age_mois", "Âge de l'enfant", "entier", "oui", "", "6", "59", "mois", "En mois révolus", ""],
    ["poids", "Poids de l'enfant", "decimal", "oui", "", "2", "30", "kg", "", ""],
    ["sexe", "Sexe de l'enfant", "choix_unique", "oui", "1=Garçon;2=Fille", "", "", "", "", ""],
    ["vaccins", "Vaccins reçus", "choix_multiples", "non", "bcg=BCG;polio=Polio;rougeole=Rougeole", "", "", "", "", ""],
    ["date_visite", "Date de la visite", "date", "oui", "", "", "", "", "", ""],
    ["oedemes", "Œdèmes bilatéraux ?", "choix_unique", "oui", "1=Oui;0=Non", "", "", "", "", "${age_mois} >= 6"],
    ["position", "Position du ménage", "gps", "non", "", "", "", "", "", ""],
  ];
  return Papa.unparse(rows);
}
