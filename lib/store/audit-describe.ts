/** Phrases lisibles pour le détail d'une entrée du journal d'audit. */
import { RULE_ENGINES } from "@/lib/engine/engines";
import { researchTypeMeta } from "@/lib/engine/research-types";
import { formatNumber, tr } from "@/lib/i18n";
import type { AuditChangeSet, ResearchType } from "@/types";

export interface ChangeLine {
  kind: "added" | "removed" | "modified";
  /** Rubrique : « Règle », « Variable »… */
  group: string;
  label: string;
  /** Pour une modification : « libellé : Poids → Poids (kg) ». */
  details?: string[];
}

function groupName(field: string): string {
  const names: Record<string, () => string> = {
    name: () => tr("Nom du projet", "Project name"),
    discipline: () => tr("Discipline", "Field"),
    researchType: () => tr("Type de recherche", "Type of research"),
    description: () => tr("Objectif de l'étude", "Study objective"),
    remote: () => tr("Formulaire lié", "Linked form"),
    outlierMethod: () => tr("Méthode des valeurs extrêmes", "Outlier method"),
    zThreshold: () => tr("Seuil z", "z threshold"),
    iqrK: () => tr("Coefficient IQR", "IQR factor"),
    report: () => tr("Rapport", "Report"),
    codebook: () => tr("Variable", "Variable"),
    rules: () => tr("Règle", "Rule"),
    derived: () => tr("Variable calculée", "Computed variable"),
    joins: () => tr("Fusion", "Merge"),
    patches: () => tr("Correction", "Correction"),
    transforms: () => tr("Transformation", "Transformation"),
    imputations: () => tr("Imputation", "Imputation"),
    appliedEngines: () => tr("Moteur appliqué", "Applied engine"),
  };
  return names[field]?.() ?? field;
}

function short(value: unknown): string {
  if (value === null || value === undefined || value === "") return "∅";
  if (typeof value === "boolean") return value ? tr("oui", "yes") : tr("non", "no");
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value.length > 60 ? `${value.slice(0, 57)}…` : value;
  const text = JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

function itemLabel(field: string, item: unknown): string {
  const value = item as Record<string, unknown>;
  switch (field) {
    case "codebook":
      return String(value.name);
    case "rules":
    case "derived":
      return String(value.name);
    case "joins":
      return `${value.source} (${value.leftKey} ↔ ${value.rightKey})`;
    case "patches":
      return `${value.setVar} = ${short(value.setValue)} ${tr("si", "if")} ${value.matchVar} = ${short(value.matchValue)}`;
    case "transforms":
      return `${value.variable} · ${value.note || `${value.op} ${value.value}`}`;
    case "imputations":
      return `${tr("ligne", "row")} ${value.rowId} · ${value.column} = ${short(value.value)}`;
    case "appliedEngines":
      return RULE_ENGINES.find((engine) => engine.id === item)?.name ?? String(item);
    default:
      return short(item);
  }
}

function fieldValue(field: string, value: unknown): string {
  if (field === "researchType" && value) return researchTypeMeta(value as ResearchType).label;
  if (field === "remote" && value && typeof value === "object") return String((value as { formName?: string }).formName ?? "");
  if (field === "report") return value ? tr("version précédente", "previous version") : "∅";
  return short(value);
}

/** Propriétés qui diffèrent entre deux versions d'un élément. */
function propertyChanges(before: unknown, after: unknown): string[] {
  const a = (before ?? {}) as Record<string, unknown>;
  const b = (after ?? {}) as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const lines: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(a[key]) === JSON.stringify(b[key])) continue;
    lines.push(`${key} : ${short(a[key])} → ${short(b[key])}`);
  }
  return lines;
}

export function describeChangeSet(changeSet: AuditChangeSet): ChangeLine[] {
  const lines: ChangeLine[] = [];
  for (const [field, change] of Object.entries(changeSet.fields)) {
    lines.push({
      kind: "modified",
      group: groupName(field),
      label: field === "report" ? tr("contenu modifié", "content changed") : `${fieldValue(field, change.before)} → ${fieldValue(field, change.after)}`,
    });
  }
  for (const [field, change] of Object.entries(changeSet.lists)) {
    const group = groupName(field);
    for (const item of change.added) lines.push({ kind: "added", group, label: itemLabel(field, item) });
    for (const { item } of change.removed) lines.push({ kind: "removed", group, label: itemLabel(field, item) });
    for (const { before, after } of change.modified) {
      lines.push({ kind: "modified", group, label: itemLabel(field, after), details: propertyChanges(before, after) });
    }
  }
  if (changeSet.raw) {
    const { before, after } = changeSet.raw;
    lines.push({
      kind: "modified",
      group: tr("Données", "Data"),
      label: tr(
        `${formatNumber(before.rows)} lignes × ${before.columns} colonnes → ${formatNumber(after.rows)} × ${after.columns}`,
        `${formatNumber(before.rows)} rows × ${before.columns} columns → ${formatNumber(after.rows)} × ${after.columns}`,
      ),
    });
  }
  return lines;
}
