import type { CellValue, DataRow } from "@/types";

/**
 * Stockage colonnaire compact des données brutes.
 *
 * Une ligne JS de 40 colonnes coûte plusieurs centaines d'octets (objet, forme cachée,
 * propriétés boxées). Ici chaque cellule coûte 1 octet d'étiquette + 8 octets si la
 * colonne contient des nombres + 4 octets si elle contient du texte (index dans un
 * dictionnaire de chaînes uniques). Les tableaux typés se clonent vers un Worker et
 * se stockent dans IndexedDB sans sérialisation JSON.
 *
 * Étiquettes : 0 = manquant, 1 = nombre, 2 = texte, 3 = faux, 4 = vrai.
 */
export const TAG_NULL = 0;
export const TAG_NUM = 1;
export const TAG_STR = 2;
export const TAG_FALSE = 3;
export const TAG_TRUE = 4;

export interface TableColumn {
  tags: Uint8Array;
  /** Présent seulement si la colonne contient au moins un nombre. */
  nums: Float64Array | null;
  /** Présent seulement si la colonne contient au moins un texte (index dans `dict`). */
  codes: Uint32Array | null;
  dict: string[];
}

export interface ColumnarTable {
  /** Identité de version : change à chaque nouvelle table (persistance, cache worker). */
  key: string;
  rowCount: number;
  /** `_id` de chaque ligne (stable, cible des corrections et de l'audit). */
  ids: Float64Array;
  names: string[];
  columns: Record<string, TableColumn>;
}

const RESERVED = new Set(["_id", "_anomalies", "_flags"]);
/** Tableau vide partagé : `addFlag` / `addAnomaly` réassignent, ils ne mutent jamais. */
export const EMPTY_LIST: string[] = Object.freeze([]) as unknown as string[];

let keyCounter = 0;
function newKey() {
  keyCounter += 1;
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `tbl_${Date.now().toString(36)}_${keyCounter}_${random}`;
}

/** Constructeur incrémental d'une colonne (dictionnaire de chaînes à la volée). */
export class ColumnBuilder {
  readonly tags: Uint8Array;
  private nums: Float64Array | null = null;
  private codes: Uint32Array | null = null;
  private readonly dict: string[] = [];
  private readonly lookup = new Map<string, number>();

  constructor(private readonly size: number) {
    this.tags = new Uint8Array(size);
  }

  set(index: number, value: CellValue | undefined) {
    if (value === null || value === undefined) return; // TAG_NULL par défaut
    if (typeof value === "number") {
      if (!this.nums) this.nums = new Float64Array(this.size);
      this.nums[index] = value;
      this.tags[index] = TAG_NUM;
    } else if (typeof value === "boolean") {
      this.tags[index] = value ? TAG_TRUE : TAG_FALSE;
    } else {
      let code = this.lookup.get(value);
      if (code === undefined) {
        code = this.dict.length;
        this.dict.push(value);
        this.lookup.set(value, code);
      }
      if (!this.codes) this.codes = new Uint32Array(this.size);
      this.codes[index] = code;
      this.tags[index] = TAG_STR;
    }
  }

  build(): TableColumn {
    return { tags: this.tags, nums: this.nums, codes: this.codes, dict: this.dict };
  }
}

export function createTable(
  names: string[],
  columns: Record<string, TableColumn>,
  ids: Float64Array,
): ColumnarTable {
  return { key: newKey(), rowCount: ids.length, ids, names, columns };
}

/** Accès sûr : ignore les propriétés héritées (`constructor`, `toString`…) après clonage structuré. */
export function getColumn(table: ColumnarTable, name: string): TableColumn | undefined {
  return Object.prototype.hasOwnProperty.call(table.columns, name) ? table.columns[name] : undefined;
}

export function cellOf(column: TableColumn, index: number): CellValue {
  switch (column.tags[index]) {
    case TAG_NUM:
      return column.nums![index];
    case TAG_STR:
      return column.dict[column.codes![index]];
    case TAG_TRUE:
      return true;
    case TAG_FALSE:
      return false;
    default:
      return null;
  }
}

export function tableFromRows(rows: DataRow[]): ColumnarTable {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (RESERVED.has(key) || seen.has(key)) continue;
      seen.add(key);
      names.push(key);
    }
  }
  const ids = new Float64Array(rows.length);
  const builders = names.map(() => new ColumnBuilder(rows.length));
  rows.forEach((row, index) => {
    ids[index] = row._id;
    for (let c = 0; c < names.length; c += 1) {
      const value = row[names[c]];
      builders[c].set(index, Array.isArray(value) ? value.join("|") : value);
    }
  });
  const columns: Record<string, TableColumn> = Object.create(null);
  names.forEach((name, c) => {
    columns[name] = builders[c].build();
  });
  return createTable(names, columns, ids);
}

/**
 * Matérialise les lignes (pour le pipeline). Chaque appel produit des objets neufs :
 * le pipeline peut les muter sans toucher à la table.
 */
export function tableToRows(table: ColumnarTable, limit = table.rowCount): DataRow[] {
  const count = Math.min(limit, table.rowCount);
  const cols = table.names.map((name) => table.columns[name]);
  const out: DataRow[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const row = { _id: table.ids[i], _anomalies: EMPTY_LIST, _flags: EMPTY_LIST } as DataRow;
    for (let c = 0; c < cols.length; c += 1) row[table.names[c]] = cellOf(cols[c], i);
    out[i] = row;
  }
  return out;
}

/** Échantillon matérialisé (détection de moteurs, guessing) sans tout convertir. */
export function sampleRows(table: ColumnarTable, size = 2000): DataRow[] {
  return tableToRows(table, size);
}

export function rowIndexById(table: ColumnarTable, id: number): number {
  // Cas usuel : _id = index + 1 (import). Sinon recherche linéaire.
  const guess = id - 1;
  if (guess >= 0 && guess < table.rowCount && table.ids[guess] === id) return guess;
  for (let i = 0; i < table.rowCount; i += 1) if (table.ids[i] === id) return i;
  return -1;
}

export function cellById(table: ColumnarTable, id: number, name: string): CellValue | undefined {
  const column = getColumn(table, name);
  if (!column) return undefined;
  const index = rowIndexById(table, id);
  return index < 0 ? undefined : cellOf(column, index);
}

/** Supprime des colonnes (partage structurel des colonnes conservées : O(colonnes)). */
export function dropColumns(table: ColumnarTable, removed: Set<string>): ColumnarTable {
  if (![...removed].some((name) => getColumn(table, name))) return table;
  const names = table.names.filter((name) => !removed.has(name));
  const columns: Record<string, TableColumn> = Object.create(null);
  for (const name of names) columns[name] = table.columns[name];
  return createTable(names, columns, table.ids);
}

/** Renomme des colonnes (O(colonnes), aucune copie de données). */
export function renameColumns(table: ColumnarTable, mapping: Map<string, string>): ColumnarTable {
  if (!mapping.size) return table;
  const names = table.names.map((name) => mapping.get(name) ?? name);
  const columns: Record<string, TableColumn> = Object.create(null);
  table.names.forEach((name, index) => {
    columns[names[index]] = table.columns[name];
  });
  return createTable(names, columns, table.ids);
}

/** Garde les `count` premières lignes (troncature au plafond du plan). */
export function sliceTable(table: ColumnarTable, count: number): ColumnarTable {
  if (count >= table.rowCount) return table;
  const columns: Record<string, TableColumn> = Object.create(null);
  for (const name of table.names) {
    const column = table.columns[name];
    columns[name] = {
      tags: column.tags.slice(0, count),
      nums: column.nums ? column.nums.slice(0, count) : null,
      codes: column.codes ? column.codes.slice(0, count) : null,
      dict: column.dict,
    };
  }
  return createTable(table.names, columns, table.ids.slice(0, count));
}

/** Taille mémoire approximative (octets) — affichée à l'utilisateur. */
export function tableBytes(table: ColumnarTable): number {
  let bytes = table.ids.byteLength;
  for (const name of table.names) {
    const column = table.columns[name];
    bytes += column.tags.byteLength;
    bytes += column.nums?.byteLength ?? 0;
    bytes += column.codes?.byteLength ?? 0;
    for (const text of column.dict) bytes += text.length * 2 + 16;
  }
  return bytes;
}

/** Buffers à transférer (zéro copie) quand la table quitte un worker qui ne la garde pas. */
export function tableTransferables(table: ColumnarTable): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>([table.ids.buffer as ArrayBuffer]);
  for (const name of table.names) {
    const column = table.columns[name];
    buffers.add(column.tags.buffer as ArrayBuffer);
    if (column.nums) buffers.add(column.nums.buffer as ArrayBuffer);
    if (column.codes) buffers.add(column.codes.buffer as ArrayBuffer);
  }
  return [...buffers];
}

/** Valide une table relue depuis le stockage (données corrompues / versions anciennes). */
export function isColumnarTable(value: unknown): value is ColumnarTable {
  if (!value || typeof value !== "object") return false;
  const table = value as Partial<ColumnarTable>;
  if (typeof table.key !== "string" || typeof table.rowCount !== "number") return false;
  if (!(table.ids instanceof Float64Array) || table.ids.length !== table.rowCount) return false;
  if (!Array.isArray(table.names) || !table.columns || typeof table.columns !== "object") return false;
  return table.names.every((name) => {
    const column = table.columns![name];
    return (
      column &&
      column.tags instanceof Uint8Array &&
      column.tags.length === table.rowCount &&
      (column.nums === null || column.nums instanceof Float64Array) &&
      (column.codes === null || column.codes instanceof Uint32Array) &&
      Array.isArray(column.dict)
    );
  });
}

export function emptyTable(): ColumnarTable {
  return createTable([], Object.create(null), new Float64Array(0));
}
