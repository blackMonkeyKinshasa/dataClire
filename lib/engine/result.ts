import {
  cellOf,
  EMPTY_LIST,
  emptyTable,
  getColumn,
  tableFromRows,
  tableTransferables,
  type ColumnarTable,
} from "@/lib/engine/table";
import type { CellValue, DataRow } from "@/types";

/**
 * Listes de chaînes par ligne, format compact « CSR » : les messages de la ligne i
 * sont `dict[codes[offsets[i]]] … dict[codes[offsets[i+1] - 1]]`.
 * 250 000 lignes sans anomalie coûtent 1 Mo (offsets), au lieu de 500 000 tableaux JS.
 */
export interface RowLists {
  offsets: Uint32Array;
  codes: Uint32Array;
  dict: string[];
}

/**
 * Résultat du pipeline, gardé en mémoire par l'interface à la place d'objets ligne.
 * `table.ids` porte le `_id` brut de chaque ligne conservée (cible des corrections).
 */
export interface CleanData {
  table: ColumnarTable;
  anomalies: RowLists;
  flags: RowLists;
  /** Lignes ayant au moins une anomalie / nombre total d'anomalies. */
  anomalyRows: number;
  anomalyTotal: number;
}

function buildLists(rows: DataRow[], pick: (row: DataRow) => string[]): RowLists {
  const offsets = new Uint32Array(rows.length + 1);
  let total = 0;
  for (let i = 0; i < rows.length; i += 1) {
    total += pick(rows[i]).length;
    offsets[i + 1] = total;
  }
  const codes = new Uint32Array(total);
  const dict: string[] = [];
  const lookup = new Map<string, number>();
  let cursor = 0;
  for (const row of rows) {
    for (const message of pick(row)) {
      let code = lookup.get(message);
      if (code === undefined) {
        code = dict.length;
        dict.push(message);
        lookup.set(message, code);
      }
      codes[cursor] = code;
      cursor += 1;
    }
  }
  return { offsets, codes, dict };
}

/** Conversion lignes → résultat compact (côté worker, avant transfert). */
export function cleanFromRows(rows: DataRow[]): CleanData {
  const anomalies = buildLists(rows, (row) => row._anomalies);
  let anomalyRows = 0;
  for (let i = 0; i < rows.length; i += 1) {
    if (anomalies.offsets[i + 1] > anomalies.offsets[i]) anomalyRows += 1;
  }
  return {
    table: tableFromRows(rows),
    anomalies,
    flags: buildLists(rows, (row) => row._flags),
    anomalyRows,
    anomalyTotal: anomalies.codes.length,
  };
}

export function emptyClean(): CleanData {
  const lists = (): RowLists => ({ offsets: new Uint32Array(1), codes: new Uint32Array(0), dict: [] });
  return { table: emptyTable(), anomalies: lists(), flags: lists(), anomalyRows: 0, anomalyTotal: 0 };
}

export function cleanTransferables(clean: CleanData): ArrayBuffer[] {
  return [
    ...tableTransferables(clean.table),
    clean.anomalies.offsets.buffer as ArrayBuffer,
    clean.anomalies.codes.buffer as ArrayBuffer,
    clean.flags.offsets.buffer as ArrayBuffer,
    clean.flags.codes.buffer as ArrayBuffer,
  ];
}

export function listAt(lists: RowLists, index: number): string[] {
  const start = lists.offsets[index];
  const end = lists.offsets[index + 1];
  if (start === end) return EMPTY_LIST;
  const out = new Array<string>(end - start);
  for (let k = start; k < end; k += 1) out[k - start] = lists.dict[lists.codes[k]];
  return out;
}

export function countAt(lists: RowLists, index: number) {
  return lists.offsets[index + 1] - lists.offsets[index];
}

export function hasAnomaly(clean: CleanData, index: number) {
  return countAt(clean.anomalies, index) > 0;
}

export function rowCount(clean: CleanData) {
  return clean.table.rowCount;
}

export function cleanRowCount(clean: CleanData) {
  return clean.table.rowCount - clean.anomalyRows;
}

/** Une ligne au format historique, à la demande (affichage, édition). */
export function materializeRow(clean: CleanData, index: number): DataRow {
  const { table } = clean;
  const row = {
    _id: table.ids[index],
    _anomalies: listAt(clean.anomalies, index),
    _flags: listAt(clean.flags, index),
  } as DataRow;
  for (const name of table.names) row[name] = cellOf(table.columns[name], index);
  return row;
}

export function cellAt(clean: CleanData, index: number, name: string): CellValue | undefined {
  const column = getColumn(clean.table, name);
  return column ? cellOf(column, index) : undefined;
}

/** Nombre de lignes dont au moins un message vérifie `test` (codes testés une seule fois). */
export function countRowsWithMessage(lists: RowLists, test: (message: string) => boolean) {
  const hits = lists.dict.map(test);
  if (!hits.some(Boolean)) return 0;
  let count = 0;
  const rows = lists.offsets.length - 1;
  for (let i = 0; i < rows; i += 1) {
    for (let k = lists.offsets[i]; k < lists.offsets[i + 1]; k += 1) {
      if (hits[lists.codes[k]]) {
        count += 1;
        break;
      }
    }
  }
  return count;
}

/** Index des lignes sans anomalie (export « conforme »). */
export function compliantIndices(clean: CleanData): Uint32Array {
  const out = new Uint32Array(cleanRowCount(clean));
  let cursor = 0;
  for (let i = 0; i < clean.table.rowCount; i += 1) {
    if (!hasAnomaly(clean, i)) {
      out[cursor] = i;
      cursor += 1;
    }
  }
  return out;
}

export function allIndices(clean: CleanData): Uint32Array {
  const out = new Uint32Array(clean.table.rowCount);
  for (let i = 0; i < out.length; i += 1) out[i] = i;
  return out;
}

/**
 * Cellule « en alerte » pour une variable (même règle que l'ancienne Matrice) : une
 * anomalie mentionne la variable, ou un marqueur `…:variable` existe sur une ligne en anomalie.
 */
export function isAlertAt(clean: CleanData, index: number, column: string) {
  if (!hasAnomaly(clean, index)) return false;
  const { anomalies, flags } = clean;
  for (let k = anomalies.offsets[index]; k < anomalies.offsets[index + 1]; k += 1) {
    if (anomalies.dict[anomalies.codes[k]].includes(column)) return true;
  }
  const suffix = `:${column}`;
  for (let k = flags.offsets[index]; k < flags.offsets[index + 1]; k += 1) {
    if (flags.dict[flags.codes[k]].endsWith(suffix)) return true;
  }
  return false;
}

/** Valide un résultat reçu d'un worker. */
export function isCleanData(value: unknown): value is CleanData {
  if (!value || typeof value !== "object") return false;
  const clean = value as Partial<CleanData>;
  return (
    !!clean.table &&
    clean.anomalies?.offsets instanceof Uint32Array &&
    clean.flags?.offsets instanceof Uint32Array &&
    clean.anomalies.offsets.length === clean.table.rowCount + 1
  );
}
