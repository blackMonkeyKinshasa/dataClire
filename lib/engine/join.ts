import { tr } from "@/lib/i18n";
import { cellOf, ColumnBuilder, createTable, getColumn, type ColumnarTable, type TableColumn } from "@/lib/engine/table";
import type { CellValue } from "@/types";

/**
 * Fusion de bases (équivalent de `merge m:1 cle using autre_base` dans Stata,
 * `left_join` / `inner_join` dans R).
 *
 * La base ouverte est la base principale (une ou plusieurs lignes par clé, ex. visites).
 * La base liée doit avoir une ligne par clé (ex. fiche d'admission, données socio) :
 * une clé répétée dans la base liée est signalée et seule sa première ligne est utilisée.
 *
 * Les `_id` des lignes gardées ne changent pas : corrections, audit et imputations
 * restent valables.
 */

export type JoinHow = "left" | "inner";
/**
 * Colonne présente dans les deux bases :
 * - `fill` : la base liée complète seulement les cases vides (`merge …, update`) ;
 * - `replace` : la base liée remplace quand elle a une valeur (`merge …, update replace`) ;
 * - `suffix` : la colonne liée est ajoutée sous un autre nom (`poids_2`).
 */
export type JoinConflict = "fill" | "replace" | "suffix";

export interface JoinOptions {
  leftKey: string;
  rightKey: string;
  how: JoinHow;
  conflict: JoinConflict;
  /** Colonnes de la base liée à apporter (par défaut : toutes sauf la clé). */
  columns?: string[];
  /** Suffixe des colonnes en conflit (mode `suffix`). */
  suffix?: string;
  /** Ajoute une colonne indicatrice (1 = base principale seule, 3 = retrouvée), comme `_merge`. */
  indicator?: string;
}

export interface JoinPreview {
  rowsBefore: number;
  rowsAfter: number;
  /** Lignes de la base principale qui retrouvent leur clé. */
  matchedRows: number;
  /** Lignes de la base principale sans correspondance (gardées ou retirées selon `how`). */
  unmatchedRows: number;
  /** Clés de la base liée jamais utilisées (`_merge == 2` dans Stata). */
  unusedKeys: number;
  /** Clés répétées dans la base liée (première ligne utilisée). */
  duplicateKeys: string[];
  /** Lignes de la base principale sans clé. */
  missingKeys: number;
  /** Colonnes ajoutées (nom final). */
  added: string[];
  /** Colonnes déjà présentes, traitées selon `conflict`. */
  conflicts: string[];
}

export function joinKeyText(value: CellValue): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value === "boolean") return value ? "1" : "0";
  const text = value.trim();
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) && /^[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?$/.test(text) ? String(n) : text;
}

function keyIndex(table: ColumnarTable, key: string) {
  const column = getColumn(table, key);
  if (!column) throw new Error(tr(`Colonne clé introuvable : ${key}`, `Key column not found: ${key}`));
  const index = new Map<string, number>();
  const duplicates = new Set<string>();
  for (let i = 0; i < table.rowCount; i += 1) {
    const text = joinKeyText(cellOf(column, i));
    if (text === null) continue;
    if (index.has(text)) duplicates.add(text);
    else index.set(text, i);
  }
  return { index, duplicates };
}

function uniqueName(base: string, taken: Set<string>) {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

interface Plan {
  preview: JoinPreview;
  /** Index de ligne dans la base liée pour chaque ligne gardée (−1 = sans correspondance). */
  matches: Int32Array;
  /** Lignes gardées de la base principale. */
  kept: Int32Array;
  /** Colonnes liées : nom source → nom final, et mode. */
  mapping: Array<{ from: string; to: string; mode: "new" | JoinConflict }>;
}

function plan(main: ColumnarTable, other: ColumnarTable, options: JoinOptions): Plan {
  const mainKey = getColumn(main, options.leftKey);
  if (!mainKey) throw new Error(tr(`Colonne clé introuvable : ${options.leftKey}`, `Key column not found: ${options.leftKey}`));
  const { index, duplicates } = keyIndex(other, options.rightKey);

  const used = new Set<string>();
  const matchAll = new Int32Array(main.rowCount).fill(-1);
  let missingKeys = 0;
  let matchedRows = 0;
  for (let i = 0; i < main.rowCount; i += 1) {
    const text = joinKeyText(cellOf(mainKey, i));
    if (text === null) {
      missingKeys += 1;
      continue;
    }
    const hit = index.get(text);
    if (hit === undefined) continue;
    matchAll[i] = hit;
    matchedRows += 1;
    used.add(text);
  }
  const keptList: number[] = [];
  for (let i = 0; i < main.rowCount; i += 1) if (options.how === "left" || matchAll[i] >= 0) keptList.push(i);
  const kept = Int32Array.from(keptList);
  const matches = Int32Array.from(keptList, (i) => matchAll[i]);

  const wanted = (options.columns ?? other.names).filter(
    (name) => name !== options.rightKey && getColumn(other, name),
  );
  const taken = new Set(main.names);
  const mapping: Plan["mapping"] = [];
  const added: string[] = [];
  const conflicts: string[] = [];
  const suffix = options.suffix || "_2";
  for (const name of wanted) {
    if (!taken.has(name)) {
      mapping.push({ from: name, to: name, mode: "new" });
      taken.add(name);
      added.push(name);
      continue;
    }
    conflicts.push(name);
    if (options.conflict === "suffix") {
      const to = uniqueName(`${name}${suffix}`, taken);
      taken.add(to);
      mapping.push({ from: name, to, mode: "new" });
      added.push(to);
    } else mapping.push({ from: name, to: name, mode: options.conflict });
  }
  if (options.indicator) {
    const name = uniqueName(options.indicator, taken);
    added.push(name);
    taken.add(name);
  }

  return {
    preview: {
      rowsBefore: main.rowCount,
      rowsAfter: kept.length,
      matchedRows,
      unmatchedRows: main.rowCount - matchedRows,
      unusedKeys: index.size - used.size,
      duplicateKeys: [...duplicates],
      missingKeys,
      added,
      conflicts,
    },
    matches,
    kept,
    mapping,
  };
}

export function previewJoin(main: ColumnarTable, other: ColumnarTable, options: JoinOptions): JoinPreview {
  return plan(main, other, options).preview;
}

/** Fusionne `other` dans `main`. Les colonnes non touchées sont partagées quand aucune ligne n'est retirée. */
export function joinTables(main: ColumnarTable, other: ColumnarTable, options: JoinOptions) {
  const { preview, matches, kept, mapping } = plan(main, other, options);
  const count = kept.length;
  const sameRows = count === main.rowCount;
  const columns: Record<string, TableColumn> = Object.create(null);

  const subset = (column: TableColumn): TableColumn => {
    if (sameRows) return column;
    const builder = new ColumnBuilder(count);
    for (let r = 0; r < count; r += 1) builder.set(r, cellOf(column, kept[r]));
    return builder.build();
  };

  const replaced = new Map(mapping.filter((item) => item.mode !== "new").map((item) => [item.to, item]));
  for (const name of main.names) {
    const column = main.columns[name];
    const conflict = replaced.get(name);
    if (!conflict) {
      columns[name] = subset(column);
      continue;
    }
    const source = other.columns[conflict.from];
    const builder = new ColumnBuilder(count);
    for (let r = 0; r < count; r += 1) {
      const current = cellOf(column, kept[r]);
      const hit = matches[r];
      const incoming = hit >= 0 ? cellOf(source, hit) : null;
      const empty = current === null || current === "";
      const has = incoming !== null && incoming !== "";
      builder.set(r, has && (conflict.mode === "replace" || empty) ? incoming : current);
    }
    columns[name] = builder.build();
  }

  const names = [...main.names];
  for (const item of mapping) {
    if (item.mode !== "new") continue;
    const source = other.columns[item.from];
    const builder = new ColumnBuilder(count);
    for (let r = 0; r < count; r += 1) if (matches[r] >= 0) builder.set(r, cellOf(source, matches[r]));
    columns[item.to] = builder.build();
    names.push(item.to);
  }
  if (options.indicator) {
    const name = preview.added[preview.added.length - 1];
    const builder = new ColumnBuilder(count);
    for (let r = 0; r < count; r += 1) builder.set(r, matches[r] >= 0 ? 3 : 1);
    columns[name] = builder.build();
    names.push(name);
  }

  const ids = sameRows ? main.ids : Float64Array.from(kept, (i) => main.ids[i]);
  return { table: createTable(names, columns, ids), preview };
}

/** Clé commune la plus probable : même nom, sinon une colonne d'identifiant de chaque côté. */
export function guessJoinKeys(mainNames: string[], otherNames: string[]): { leftKey: string; rightKey: string } | null {
  const idLike = /(^|_)(id|code|uuid|key|cle|num|numero|identifiant)($|_)|_id$|^id_/i;
  const common = mainNames.filter((name) => otherNames.includes(name));
  const commonId = common.find((name) => idLike.test(name));
  if (commonId) return { leftKey: commonId, rightKey: commonId };
  const lowerOther = new Map(otherNames.map((name) => [name.toLowerCase(), name]));
  for (const name of mainNames) {
    const match = lowerOther.get(name.toLowerCase());
    if (match && idLike.test(name)) return { leftKey: name, rightKey: match };
  }
  if (common.length) return { leftKey: common[0], rightKey: common[0] };
  const left = mainNames.find((name) => idLike.test(name));
  const right = otherNames.find((name) => idLike.test(name));
  return left && right ? { leftKey: left, rightKey: right } : null;
}
