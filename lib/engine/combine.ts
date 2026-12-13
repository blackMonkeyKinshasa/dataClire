/**
 * Réunir plusieurs colonnes en une : pour chaque ligne, la première valeur remplie
 * (ordre des colonnes choisi par l'utilisateur). Équivalent de `coalesce()` (R / SQL)
 * ou `egen x = rowfirst(a b)` (Stata), mais écrit dans la table : les colonnes
 * d'origine peuvent ensuite être supprimées sans perdre le résultat.
 */
import { cellOf, ColumnBuilder, createTable, getColumn, type ColumnarTable, type TableColumn } from "@/lib/engine/table";
import type { CellValue } from "@/types";

export type CombineStats = {
  /** Lignes où au moins une colonne est remplie. */
  filled: number;
  /** Lignes vides dans toutes les colonnes. */
  empty: number;
  /** Lignes où deux colonnes sont remplies avec des valeurs différentes (la première gagne). */
  conflicts: number;
  /** Exemples de conflits, pour les montrer avant de confirmer. */
  examples: Array<{ id: number; values: string[] }>;
};

function filledValue(value: CellValue | undefined) {
  return value !== null && value !== undefined && !(typeof value === "string" && value.trim() === "");
}

function sourceColumns(table: ColumnarTable, sources: string[]) {
  return sources.map((name) => getColumn(table, name)).filter((column): column is TableColumn => Boolean(column));
}

/** Ce que donnera la réunion, sans rien modifier. */
export function combinePreview(table: ColumnarTable, sources: string[]): CombineStats {
  const columns = sourceColumns(table, sources);
  const stats: CombineStats = { filled: 0, empty: 0, conflicts: 0, examples: [] };
  for (let index = 0; index < table.rowCount; index += 1) {
    const values = columns.map((column) => cellOf(column, index)).filter(filledValue);
    if (!values.length) {
      stats.empty += 1;
      continue;
    }
    stats.filled += 1;
    const distinct = new Set(values.map((value) => String(value)));
    if (distinct.size > 1) {
      stats.conflicts += 1;
      if (stats.examples.length < 5) stats.examples.push({ id: table.ids[index], values: [...distinct] });
    }
  }
  return stats;
}

/** Nouvelle table avec la colonne `name` ajoutée à la fin (les colonnes d'origine restent). */
export function combineColumns(table: ColumnarTable, sources: string[], name: string): ColumnarTable {
  const columns = sourceColumns(table, sources);
  const builder = new ColumnBuilder(table.rowCount);
  for (let index = 0; index < table.rowCount; index += 1) {
    for (const column of columns) {
      const value = cellOf(column, index);
      if (filledValue(value)) {
        builder.set(index, value);
        break;
      }
    }
  }
  return createTable([...table.names, name], { ...table.columns, [name]: builder.build() }, table.ids);
}
