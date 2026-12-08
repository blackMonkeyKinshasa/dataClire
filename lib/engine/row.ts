import type { DataRow } from "@/types";

/**
 * Copie superficielle d'une ligne.
 *
 * Les lignes importées sont construites colonne par colonne (`parse.ts`) : au-delà
 * d'une vingtaine de colonnes, V8 sort du chemin rapide pour `{ ...row }` et la copie
 * devient ~5× plus lente qu'une boucle sur les clés (mesuré : 25 000 × 43 colonnes,
 * ~1,7 s contre ~0,35 s). Le pipeline copie chaque ligne plusieurs fois : à utiliser
 * à la place du spread dans les boucles chaudes.
 */
export function copyRow(row: DataRow): DataRow {
  const next = {} as DataRow;
  const keys = Object.keys(row);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    next[key] = row[key];
  }
  return next;
}

/** Copie d'une ligne avec une colonne (re)définie. */
export function withCell(row: DataRow, key: string, value: DataRow[string]): DataRow {
  const next = copyRow(row);
  next[key] = value;
  return next;
}
