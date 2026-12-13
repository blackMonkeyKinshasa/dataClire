import { inferCodebookFromTable } from "@/lib/engine/infer";
import { derivedOutputNames } from "@/lib/engine/panel";
import { cellOf, getColumn, type ColumnarTable } from "@/lib/engine/table";
import { tr } from "@/lib/i18n";
import { usesChildNutritionDefaults } from "@/lib/engine/research-types";
import type { CellPatch, Project } from "@/types";

/**
 * Identifiant stable d'une soumission : `_uuid` Kobo (→ « uuid ») ou `__id` ODK
 * (→ « instance_id »). Le numéro de ligne, lui, change dès qu'une soumission est
 * supprimée sur le serveur.
 */
export const SUBMISSION_KEYS = ["uuid", "instance_id", "instanceid", "meta_instanceid"];

export function submissionKey(names: string[]) {
  return SUBMISSION_KEYS.find((key) => names.includes(key));
}

function keyValues(table: ColumnarTable, key: string) {
  const column = getColumn(table, key);
  const values: string[] = [];
  if (!column) return values;
  for (let index = 0; index < table.rowCount; index += 1) {
    const value = cellOf(column, index);
    values.push(value === null || value === undefined ? "" : String(value));
  }
  return values;
}

/**
 * Corrections faites dans la Matrice (« ligne n° X ») → « uuid = … » : elles suivent
 * la soumission, même si l'ordre des lignes change au serveur.
 */
export function anchorRowPatches(patches: CellPatch[], raw: ColumnarTable, key: string): CellPatch[] {
  const values = keyValues(raw, key);
  return patches.map((patch) => {
    if (patch.matchVar !== "_id" || patch.matchVar2) return patch;
    const value = values[Number(patch.matchValue) - 1];
    return value ? { ...patch, matchVar: key, matchValue: value } : patch;
  });
}

export type SyncOutcome =
  | { ok: true; project: Project; added: number; removed: number; newColumns: string[] }
  | { ok: false; reason: "joined" };

/**
 * Remplace les données brutes par la version du serveur en gardant tout le travail :
 * dictionnaire, règles, corrections, transformations, variables calculées, rapport.
 * Les colonnes apparues dans le formulaire sont ajoutées au dictionnaire.
 */
export function mergeSyncedTable(project: Project, table: ColumnarTable, now: string): SyncOutcome {
  // Une base fusionnée vit dans `raw` : la remplacer perdrait la fusion.
  if (project.joins?.length) return { ok: false, reason: "joined" };
  const key = submissionKey(table.names);
  const oldKey = key && project.raw.names.includes(key) ? key : undefined;
  let added = Math.max(0, table.rowCount - project.raw.rowCount);
  let removed = Math.max(0, project.raw.rowCount - table.rowCount);
  if (oldKey) {
    const before = new Set(keyValues(project.raw, oldKey));
    const after = new Set(keyValues(table, oldKey));
    added = [...after].filter((value) => value && !before.has(value)).length;
    removed = [...before].filter((value) => value && !after.has(value)).length;
  }
  const patches = oldKey ? anchorRowPatches(project.patches ?? [], project.raw, oldKey) : (project.patches ?? []);

  const known = new Set([
    ...project.codebook.map((variable) => variable.name),
    ...(project.derived ?? []).flatMap((item) => derivedOutputNames(item)),
  ]);
  const newColumns = table.names.filter((name) => !known.has(name));
  const inferred = newColumns.length
    ? inferCodebookFromTable({ ...table, names: newColumns }, { childRanges: usesChildNutritionDefaults(project.researchType) })
    : [];
  const codebook = [...project.codebook, ...inferred];
  const provider = project.remote?.provider === "odk" ? "ODK Central" : "KoboToolbox";
  const detail = tr(
    `${provider} « ${project.remote?.formName ?? project.dataset.name} » : +${added} nouvelle(s) réponse(s), ${removed} retirée(s), ${table.rowCount} au total${newColumns.length ? `, nouvelles colonnes : ${newColumns.join(", ")}` : ""}.`,
    `${provider} “${project.remote?.formName ?? project.dataset.name}”: +${added} new response(s), ${removed} removed, ${table.rowCount} in all${newColumns.length ? `, new columns: ${newColumns.join(", ")}` : ""}.`,
  );
  const next: Project = {
    ...project,
    raw: table,
    codebook,
    patches,
    // Estimations en attente : calculées sur l'ancienne version, à refaire.
    imputations: (project.imputations ?? []).filter((item) => item.status !== "pending"),
    dataset: { ...project.dataset, rowCount: table.rowCount, columnCount: codebook.length },
    remote: project.remote && { ...project.remote, lastSyncAt: now, lastAdded: added },
    updatedAt: now,
    auditLog: [
      { id: `log_sync_${now}`, timestamp: now, user: "Research_User", action: tr("Synchronisation", "Sync"), details: detail },
      ...project.auditLog,
    ],
  };
  return { ok: true, project: next, added, removed, newColumns };
}
