/**
 * Définition d'un formulaire distant (questions, pas les réponses) ramenée à des
 * feuilles XLSForm `survey` / `choices`, que `lib/collect/import-questions.ts`
 * sait lire. Aucune donnée collectée ne passe par ici.
 *
 * - KoboToolbox : `content` de l'API v2 (`/api/v2/assets/{uid}/`), un XLSForm en
 *   JSON dont les libellés sont des tableaux (une case par traduction) ;
 * - ODK Central : le fichier XLSForm déposé (`/forms/{id}.xlsx`), lu tel quel.
 */
import * as XLSX from "xlsx";

export interface FormSheet {
  name: string;
  rows: Array<Array<string | number | null>>;
}

/** Plafond : un questionnaire, même très long, tient largement dedans. */
const MAX_ROWS = 5000;
const SURVEY_COLUMNS = ["type", "name", "label", "hint", "required", "constraint", "relevant", "parameters", "appearance"] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function cell(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/** Traduction à garder : le français si le formulaire en a une, sinon la première. */
export function preferredTranslation(translations: unknown): number {
  if (!Array.isArray(translations)) return 0;
  const index = translations.findIndex((name) => typeof name === "string" && /\(fr\)|fran[cç]ais|french/i.test(name));
  return index < 0 ? 0 : index;
}

function translated(value: unknown, index: number): string {
  if (Array.isArray(value)) return cell(value[index] ?? value.find((item) => typeof item === "string" && item) ?? "");
  return cell(value);
}

/** `content` d'un formulaire KoboToolbox → feuilles `survey` et `choices`. */
export function koboContentToSheets(content: unknown): FormSheet[] {
  const body = asRecord(content);
  const lang = preferredTranslation(body.translations);
  const surveyRows = (Array.isArray(body.survey) ? body.survey : []).slice(0, MAX_ROWS).map(asRecord);
  const survey: FormSheet = {
    name: "survey",
    rows: [
      [...SURVEY_COLUMNS],
      ...surveyRows.map((row) => {
        const type = cell(row.type);
        const list = cell(row.select_from_list_name);
        const required = row.required === true || /^(true|yes|true\(\))$/i.test(cell(row.required));
        return [
          list && type.startsWith("select_") ? `${type} ${list}` : type,
          cell(row.name) || cell(row.$autoname),
          translated(row.label, lang),
          translated(row.hint, lang),
          required ? "yes" : "",
          cell(row.constraint),
          cell(row.relevant),
          typeof row.parameters === "string" ? row.parameters : "",
          cell(row.appearance),
        ];
      }),
    ],
  };
  const choiceRows = (Array.isArray(body.choices) ? body.choices : []).slice(0, MAX_ROWS * 4).map(asRecord);
  const choices: FormSheet = {
    name: "choices",
    rows: [["list_name", "name", "label"], ...choiceRows.map((row) => [cell(row.list_name), cell(row.name) || cell(row.$autovalue), translated(row.label, lang)])],
  };
  return [survey, choices];
}

/** XLSForm (fichier) → feuilles, valeurs seulement (ni formules, ni styles). */
export function workbookToSheets(buffer: ArrayBuffer | Uint8Array): FormSheet[] {
  const workbook = XLSX.read(buffer, { type: "array", sheetRows: MAX_ROWS + 1, cellFormula: false, cellHTML: false, cellStyles: false });
  return workbook.SheetNames.filter((name) => /^(survey|choices)$/i.test(name.trim())).map((name) => ({
    name: name.trim().toLowerCase(),
    rows: XLSX.utils
      .sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: true, defval: null })
      .map((line) => line.map((value) => (typeof value === "number" ? value : value === null || value === undefined ? null : String(value)))),
  }));
}
