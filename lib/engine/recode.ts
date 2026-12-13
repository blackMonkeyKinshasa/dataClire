/**
 * Regrouper des réponses d'une variable (« Feminin », « F », « femme » → « Féminin »).
 *
 * Un regroupement est une série de corrections ordinaires (`CellPatch`) où la
 * condition et la cible portent sur la même colonne : « si sexe vaut "F", écrire
 * "Féminin" dans sexe ». Elles passent donc par le pipeline, l'audit et les scripts
 * (Stata `replace sexe = "Féminin" if sexe == "F"`) sans mécanisme nouveau.
 */
import { cellOf, getColumn, type ColumnarTable } from "@/lib/engine/table";
import { uid } from "@/lib/utils";
import type { CellPatch } from "@/types";

export const REGROUP_NOTE = "regroupement";

export type ValueCount = { value: string; count: number };

/** Réponses distinctes d'une colonne (cases vides exclues), les plus fréquentes d'abord. */
export function distinctValues(table: ColumnarTable, name: string, limit = 300): ValueCount[] {
  const column = getColumn(table, name);
  if (!column) return [];
  const counts = new Map<string, number>();
  for (let index = 0; index < table.rowCount; index += 1) {
    const cell = cellOf(column, index);
    if (cell === null || cell === undefined || cell === "") continue;
    const key = String(cell);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "fr"))
    .slice(0, limit);
}

/** Forme de comparaison : sans accents, sans majuscules, espaces réduits. */
export function normalizeAnswer(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Réponses qui ne diffèrent que par les accents, les majuscules ou les espaces.
 * Cible proposée : la variante la plus fréquente.
 */
export function suggestGroups(values: ValueCount[]): Array<{ target: string; members: string[] }> {
  const groups = new Map<string, ValueCount[]>();
  for (const item of values) {
    const key = normalizeAnswer(item.value);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()]
    .filter((members) => members.length > 1)
    .map((members) => {
      const sorted = [...members].sort((a, b) => b.count - a.count);
      return { target: sorted[0].value, members: sorted.map((item) => item.value) };
    });
}

/** Les corrections qui forment un regroupement sur cette variable. */
export function regroupPatchesOf(patches: CellPatch[], variable: string) {
  return patches.filter(
    (patch) =>
      patch.note === REGROUP_NOTE &&
      patch.matchVar === variable &&
      patch.setVar === variable &&
      !patch.matchVar2 &&
      !patch.expand,
  );
}

/**
 * Ajoute le regroupement `values` → `target`. Un ancien regroupement d'une même
 * réponse est remplacé (une réponse ne va que vers une seule cible).
 */
export function addRegroup(patches: CellPatch[], variable: string, values: string[], target: string): CellPatch[] {
  const sources = values.filter((value) => value !== target);
  const replaced = new Set(sources);
  const kept = patches.filter(
    (patch) => !(regroupPatchesOf([patch], variable).length && replaced.has(String(patch.matchValue))),
  );
  return [
    ...kept,
    ...sources.map((value) => ({
      id: uid("patch"),
      matchVar: variable,
      matchValue: value,
      setVar: variable,
      setValue: target,
      note: REGROUP_NOTE,
    })),
  ];
}
