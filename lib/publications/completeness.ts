/**
 * Complétude de la base nettoyée derrière un rapport publié : part des cellules remplies.
 * Mesurée dans le navigateur au moment de publier (la base ne quitte pas l'appareil :
 * seul le rapport PDF est envoyé). Une cellule est vide si elle est absente, ne contient que des
 * espaces, ou vaut un code manquant déclaré dans le dictionnaire (99, 999…).
 */

/** Seuil pour publier au grand public (ADR 0013). */
export const PUBLIC_MIN_COMPLETENESS = 90;

export type PublishedVariable = {
  name: string;
  label: string;
  type: string;
  unit?: string;
  missingValues: string[];
};

export function isFilled(value: unknown, missing: ReadonlySet<string>) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  return text !== "" && !missing.has(text);
}

export type CompletenessResult = {
  /** Pourcentage arrondi au centième. */
  overall: number;
  byColumn: Record<string, number>;
  rows: number;
  columns: number;
};

/**
 * `cell(row, column)` renvoie la valeur ; `missingByColumn` les codes manquants.
 * Une table vide (aucune ligne ou aucune colonne) est complète à 0 %.
 */
export function computeCompleteness(
  columns: string[],
  rowCount: number,
  cell: (row: number, column: number) => unknown,
  missingByColumn: Record<string, string[]>,
): CompletenessResult {
  const byColumn: Record<string, number> = {};
  let filled = 0;
  columns.forEach((name, c) => {
    const missing = new Set((missingByColumn[name] ?? []).map((value) => String(value).trim()));
    let columnFilled = 0;
    for (let r = 0; r < rowCount; r += 1) {
      if (isFilled(cell(r, c), missing)) columnFilled += 1;
    }
    filled += columnFilled;
    byColumn[name] = rowCount ? round2((columnFilled / rowCount) * 100) : 0;
  });
  const total = rowCount * columns.length;
  return { overall: total ? round2((filled / total) * 100) : 0, byColumn, rows: rowCount, columns: columns.length };
}

function round2(value: number) {
  return Math.floor(value * 100) / 100;
}

export function missingByColumn(codebook: PublishedVariable[]) {
  return Object.fromEntries(codebook.map((variable) => [variable.name, variable.missingValues]));
}
