/**
 * Réponses d'une question à choix reprises d'une liste existante : texte collé, fichier
 * .txt / .md, ou une colonne d'un CSV / Excel d'une enquête précédente.
 *
 * Formes reconnues, une réponse par ligne :
 *   Oui                    → code 1, 2, 3… dans l'ordre
 *   1=Oui · 1: Oui · 1;Oui · 1<tab>Oui · 1, Oui · 1 - Oui    → code donné
 *   - Oui · * Oui · 1. Oui · 1) Oui · - [ ] Oui · | 1 | Oui |  → listes et tableaux Markdown
 * ou sur une seule ligne, séparées par « ; », « , » ou « | » : « Oui;Non;Ne sait pas ».
 * Doublons retirés (même texte, sans tenir compte des majuscules ni des accents).
 */
import type { Choice } from "@/lib/collect/form";

/** Au-delà, une question à choix devient illisible sur un téléphone. */
export const MAX_IMPORTED_CHOICES = 500;

const CODE = /^-?[A-Za-z0-9_.]{1,20}$/;
const NUMERIC = /^-?\d{1,9}$/;

export interface ParsedChoices {
  choices: Choice[];
  /** Lignes ignorées : doublons, vides, ou au-delà du plafond. */
  skipped: number;
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Retire la décoration Markdown d'une ligne ; null pour une ligne sans réponse (titre, séparateur). */
function cleanLine(line: string): string | null {
  let text = line.trim();
  if (!text || /^#{1,6}\s/.test(text) || /^(```|---+|\*\*\*+|___+)$/.test(text)) return null;
  // Ligne de séparation d'un tableau Markdown : | --- | :---: |
  if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(text)) return null;
  if (text.startsWith("|") && text.endsWith("|") && text.length > 1) {
    const cells = text
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    return cells.filter(Boolean).join("\t") || null;
  }
  text = text
    .replace(/^>\s*/, "")
    .replace(/^[-*+•]\s+(\[[ xX]\]\s+)?/, "")
    .replace(/^\[[ xX]\]\s+/, "");
  // « 1. Oui » / « 1) Oui » : numéro de liste (gardé comme code s'il est seul devant le texte).
  const numbered = /^(\d{1,9})[.)]\s+(.+)$/.exec(text);
  if (numbered) text = `${numbered[1]}\t${numbered[2]}`;
  text = text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  return text || null;
}

/** « code séparateur texte » → réponse codée ; sinon texte seul. */
function splitCoded(line: string): { value?: string; label: string } {
  // « = » ou tabulation : code court sans espace (« M=Masculin », « 1<tab>Oui »).
  const strong = /^\s*([^=\t]{1,20}?)\s*(?:=|\t)\s*(.+)$/.exec(line);
  if (strong && CODE.test(strong[1].trim()) && strong[2].trim()) return { value: strong[1].trim(), label: strong[2].trim() };
  // « : », « ; », « , » ou « - » : seulement derrière un code numérique
  // (« Autre : préciser » et « Eau, assainissement » restent des textes).
  const weak = /^\s*(-?\d{1,9})\s*(?::|;|,|\s-\s)\s*(.+)$/.exec(line);
  if (weak && weak[2].trim()) return { value: weak[1], label: weak[2].trim() };
  return { label: line.trim() };
}

/** Réponses rangées : doublons retirés, codes manquants numérotés après les codes donnés. */
export function finalizeChoices(items: { value?: string; label: string }[]): ParsedChoices {
  const seenLabels = new Set<string>();
  const seenValues = new Set<string>();
  const kept: { value?: string; label: string }[] = [];
  let skipped = 0;
  for (const item of items) {
    const label = item.label.replace(/\s+/g, " ").trim();
    const key = fold(label);
    const value = item.value?.trim();
    if (!label || seenLabels.has(key) || (value && seenValues.has(value)) || kept.length >= MAX_IMPORTED_CHOICES) {
      skipped += 1;
      continue;
    }
    seenLabels.add(key);
    if (value) seenValues.add(value);
    kept.push({ value, label });
  }
  let next = 1;
  for (const value of seenValues) if (NUMERIC.test(value)) next = Math.max(next, Number(value) + 1);
  const choices = kept.map((item) => {
    if (item.value) return { value: item.value, label: item.label };
    while (seenValues.has(String(next))) next += 1;
    const value = String(next++);
    seenValues.add(value);
    return { value, label: item.label };
  });
  return { choices, skipped };
}

/** Texte collé ou fichier texte / Markdown. */
export function parseChoiceText(text: string): ParsedChoices {
  const raw = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  // En-tête d'un tableau Markdown (ligne suivie de | --- |) : pas une réponse.
  const isRule = (line: string | undefined) => line !== undefined && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
  const lines = raw
    .filter((line, index) => !isRule(raw[index + 1]))
    .map(cleanLine)
    .filter((line): line is string => line !== null);
  let items: string[] = lines;
  if (lines.length === 1) {
    // Une seule ligne : liste séparée. « 1=Oui;2=Non » garde ses codes.
    const separator = [";", "|", ","].find((sep) => lines[0].includes(sep));
    if (separator) items = lines[0].split(separator);
  }
  return finalizeChoices(
    items
      .map((item) => item.trim())
      .filter(Boolean)
      .map(splitCoded),
  );
}

/** Colonnes d'un tableau (CSV, Excel) : en-tête et nombre de valeurs différentes. */
export function sheetColumns(rows: unknown[][]): { index: number; name: string; distinct: number }[] {
  const header = rows[0] ?? [];
  const width = Math.max(header.length, ...rows.slice(1, 200).map((row) => row.length));
  return Array.from({ length: width }, (_, index) => {
    const values = new Set<string>();
    for (const row of rows.slice(1)) {
      const cell = String(row[index] ?? "").trim();
      if (cell) values.add(fold(cell));
    }
    return { index, name: String(header[index] ?? "").trim() || `Colonne ${index + 1}`, distinct: values.size };
  }).filter((column) => column.distinct > 0);
}

/**
 * Réponses tirées d'une colonne (valeurs différentes, dans l'ordre d'apparition), avec en
 * option une colonne de codes. Une cellule « Eau;Électricité » (choix multiples d'une
 * enquête précédente) donne deux réponses.
 */
export function choicesFromColumn(rows: unknown[][], labelColumn: number, codeColumn?: number): ParsedChoices {
  const items: { value?: string; label: string }[] = [];
  for (const row of rows.slice(1)) {
    const cell = String(row[labelColumn] ?? "").trim();
    if (!cell) continue;
    const code = codeColumn === undefined ? undefined : String(row[codeColumn] ?? "").trim() || undefined;
    if (code === undefined && /[;|]/.test(cell)) {
      for (const part of cell.split(/[;|]/)) if (part.trim()) items.push({ label: part.trim() });
    } else {
      items.push({ value: code && CODE.test(code) ? code : undefined, label: cell });
    }
  }
  return finalizeChoices(items);
}

/** Ajout à la suite des réponses existantes : textes déjà présents ignorés, codes sans collision. */
export function appendChoices(current: Choice[], incoming: Choice[]): ParsedChoices {
  const existing = current.filter((choice) => choice.label.trim());
  const labels = new Set(existing.map((choice) => fold(choice.label)));
  const fresh = incoming.filter((choice) => !labels.has(fold(choice.label)));
  const taken = new Set(existing.map((choice) => choice.value));
  const clash = fresh.some((choice) => taken.has(choice.value));
  const merged = finalizeChoices([...existing, ...fresh.map((choice) => ({ value: clash ? undefined : choice.value, label: choice.label }))]);
  return { choices: merged.choices, skipped: incoming.length - fresh.length + merged.skipped };
}
