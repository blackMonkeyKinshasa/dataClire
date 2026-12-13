/**
 * Détail et annulation des entrées du journal d'audit.
 *
 * À chaque mise à jour d'un projet qui ajoute une entrée d'audit, on garde ce qui a
 * changé dans CETTE mise à jour (et rien d'autre) : champs simples (nom, type…) avant /
 * après, et pour les listes (règles, dictionnaire, correctifs…) les éléments ajoutés,
 * retirés ou modifiés. Ce détail est compact, persisté avec le projet, et permet :
 * - d'afficher les modifications d'une entrée ;
 * - de les annuler une à une, même si d'autres modifications ont suivi.
 *
 * Les données brutes (`raw`, colonnes et lignes) sont gardées en mémoire seulement :
 * une fusion, une suppression de colonne ou une synchro s'annule tant que la page n'a
 * pas été rechargée, et seulement si les données n'ont pas changé depuis.
 */
import type { ColumnarTable } from "@/lib/engine/table";
import type { AuditChangeSet, FieldChange, ListChange, Project } from "@/types";

/** Champs simples suivis (valeur entière avant / après). */
export const SCALAR_FIELDS = [
  "name",
  "discipline",
  "researchType",
  "description",
  "remote",
  "outlierMethod",
  "zThreshold",
  "iqrK",
  "report",
] as const;

/** Listes suivies élément par élément, avec la clé qui identifie un élément. */
export const LIST_FIELDS = {
  codebook: (item: unknown) => (item as { name: string }).name,
  rules: (item: unknown) => (item as { id: string }).id,
  derived: (item: unknown) => (item as { id: string }).id,
  joins: (item: unknown) => (item as { id: string }).id,
  patches: (item: unknown) => (item as { id: string }).id,
  transforms: (item: unknown) => (item as { id: string }).id,
  imputations: (item: unknown) => (item as { id: string }).id,
  appliedEngines: (item: unknown) => String(item),
} as const;

export type ScalarField = (typeof SCALAR_FIELDS)[number];
export type ListField = keyof typeof LIST_FIELDS;

/** Nombre d'entrées dont le détail est gardé (les plus récentes). */
export const MAX_CHANGE_SETS = 60;
/** Nombre de versions des données brutes gardées en mémoire pour l'annulation. */
const MAX_RAW_SNAPSHOTS = 8;

const rawSnapshots = new Map<string, { before: ColumnarTable; after: ColumnarTable }>();

function same(a: unknown, b: unknown) {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

function listOf(project: Project, field: ListField): unknown[] {
  return ((project as unknown as Record<string, unknown>)[field] as unknown[] | undefined) ?? [];
}

function diffList(field: ListField, before: unknown[], after: unknown[]): ListChange | null {
  if (before === after) return null;
  const keyOf = LIST_FIELDS[field];
  const beforeMap = new Map(before.map((item, index) => [keyOf(item), { item, index }]));
  const afterMap = new Map(after.map((item) => [keyOf(item), item]));
  const change: ListChange = { added: [], removed: [], modified: [] };
  for (const item of after) {
    const previous = beforeMap.get(keyOf(item));
    if (!previous) change.added.push(item);
    else if (!same(previous.item, item)) change.modified.push({ before: previous.item, after: item });
  }
  for (const [key, { item, index }] of beforeMap) {
    if (!afterMap.has(key)) change.removed.push({ item, index });
  }
  return change.added.length || change.removed.length || change.modified.length ? change : null;
}

function tableShape(table: ColumnarTable) {
  return { rows: table.rowCount, columns: table.names.length };
}

/** Ce qui a changé entre deux versions d'un projet (sans le journal ni le calcul). */
export function diffProjects(before: Project, after: Project): Omit<AuditChangeSet, "entryIds"> | null {
  const fields: Record<string, FieldChange> = {};
  const lists: Record<string, ListChange> = {};
  for (const field of SCALAR_FIELDS) {
    const a = before[field];
    const b = after[field];
    if (a !== b && !same(a, b)) fields[field] = { before: a ?? null, after: b ?? null };
  }
  for (const field of Object.keys(LIST_FIELDS) as ListField[]) {
    const change = diffList(field, listOf(before, field), listOf(after, field));
    if (change) lists[field] = change;
  }
  const rawChanged = !!before.raw && !!after.raw && before.raw !== after.raw;
  if (!Object.keys(fields).length && !Object.keys(lists).length && !rawChanged) return null;
  return {
    fields,
    lists,
    ...(rawChanged
      ? { raw: { before: tableShape(before.raw), after: tableShape(after.raw), afterKey: after.raw.key } }
      : {}),
  };
}

/**
 * Appelé à chaque mise à jour d'un projet : si des entrées d'audit ont été ajoutées,
 * on leur attache le détail de ce qui a changé.
 */
export function recordAuditChanges(previous: Project, next: Project): Project {
  const top = previous.auditLog[0]?.id;
  if (next.auditLog === previous.auditLog || next.auditLog[0]?.id === top) return next;
  const fresh: string[] = [];
  for (const entry of next.auditLog) {
    if (entry.id === top) break;
    fresh.push(entry.id);
  }
  if (!fresh.length) return next;
  const diff = diffProjects(previous, next);
  if (!diff) return next;
  if (diff.raw) {
    rawSnapshots.set(fresh[0], { before: previous.raw, after: next.raw });
    while (rawSnapshots.size > MAX_RAW_SNAPSHOTS) rawSnapshots.delete(rawSnapshots.keys().next().value!);
  }
  const changeSet: AuditChangeSet = { entryIds: fresh, ...diff };
  return { ...next, auditChanges: [changeSet, ...(next.auditChanges ?? [])].slice(0, MAX_CHANGE_SETS) };
}

export function changeSetFor(project: Project, entryId: string): AuditChangeSet | undefined {
  return project.auditChanges?.find((set) => set.entryIds.includes(entryId));
}

export type UndoCheck =
  | { ok: true; conflicts: string[] }
  | { ok: false; reason: "nothing" | "undone" | "raw_lost" | "raw_changed" };

/**
 * Peut-on annuler ? `conflicts` liste les éléments modifiés depuis (ils reprendront
 * quand même leur valeur d'avant).
 */
export function checkUndo(project: Project, changeSet: AuditChangeSet | undefined): UndoCheck {
  if (!changeSet) return { ok: false, reason: "nothing" };
  if (changeSet.undoneBy) return { ok: false, reason: "undone" };
  if (changeSet.raw) {
    const snapshot = rawSnapshots.get(changeSet.entryIds[0]);
    if (!snapshot) return { ok: false, reason: "raw_lost" };
    if (project.raw !== snapshot.after) return { ok: false, reason: "raw_changed" };
  }
  const conflicts: string[] = [];
  for (const [field, change] of Object.entries(changeSet.fields)) {
    if (!same((project as unknown as Record<string, unknown>)[field] ?? null, change.after)) conflicts.push(field);
  }
  for (const [field, change] of Object.entries(changeSet.lists)) {
    const keyOf = LIST_FIELDS[field as ListField];
    const current = new Map(listOf(project, field as ListField).map((item) => [keyOf(item), item]));
    const touched =
      change.added.some((item) => !same(current.get(keyOf(item)), item)) ||
      change.modified.some(({ after }) => !same(current.get(keyOf(after)), after)) ||
      change.removed.some(({ item }) => current.has(keyOf(item)));
    if (touched) conflicts.push(field);
  }
  return { ok: true, conflicts };
}

/**
 * Remet les valeurs d'avant de cette entrée sur l'état actuel du projet, sans toucher
 * aux autres modifications. Le journal n'est pas modifié ici (voir `undoAuditEntry`).
 */
export function revertChangeSet(project: Project, changeSet: AuditChangeSet): Project {
  const next = { ...project } as unknown as Record<string, unknown>;
  for (const [field, change] of Object.entries(changeSet.fields)) {
    next[field] = change.before ?? undefined;
  }
  for (const [field, change] of Object.entries(changeSet.lists)) {
    const keyOf = LIST_FIELDS[field as ListField];
    const added = new Set(change.added.map(keyOf));
    const restored = new Map(change.modified.map(({ before }) => [keyOf(before), before]));
    let list = listOf(project, field as ListField)
      .filter((item) => !added.has(keyOf(item)))
      .map((item) => restored.get(keyOf(item)) ?? item);
    const present = new Set(list.map(keyOf));
    for (const { item, index } of [...change.removed].sort((a, b) => a.index - b.index)) {
      if (present.has(keyOf(item))) continue;
      list = [...list.slice(0, index), item, ...list.slice(index)];
    }
    next[field] = list;
  }
  if (changeSet.raw) {
    const snapshot = rawSnapshots.get(changeSet.entryIds[0]);
    if (snapshot) next.raw = snapshot.before;
  }
  return next as unknown as Project;
}

/** Pour les tests : oublie les versions des données gardées en mémoire. */
export function forgetRawSnapshots() {
  rawSnapshots.clear();
}
