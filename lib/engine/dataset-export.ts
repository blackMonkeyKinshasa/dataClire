import { tableToCsvParts, tableToXlsx } from "@/lib/engine/parse";
import { allIndices, compliantIndices } from "@/lib/engine/result";
import { downloadBlob, downloadText } from "@/lib/utils";
import type { CodebookVariable, Project } from "@/types";

/** Colonnes de la base propre : celles cochées « Dans l'export » (toutes par défaut). */
export function isExported(variable: CodebookVariable) {
  return variable.exported !== false;
}

export function datasetColumns(project: Project) {
  return project.codebook.filter(isExported).map((variable) => variable.name);
}

/**
 * Le projet tel que le voient le rapport et ses exports : seulement les colonnes
 * gardées. Lecture seule — ne jamais l'enregistrer à la place du projet.
 */
export function projectForExport(project: Project): Project {
  if (project.codebook.every(isExported)) return project;
  const codebook = project.codebook.filter(isExported);
  const kept = new Set(codebook.map((variable) => variable.name));
  const keep = (name?: string) => (name && kept.has(name) ? name : undefined);
  const report = project.report && {
    ...project.report,
    featuredVars: project.report.featuredVars.filter((name) => kept.has(name)),
    // Un bloc réglé sur une colonne retirée revient à son choix automatique.
    blocks: project.report.blocks.map((block) => ({
      ...block,
      variable: keep(block.variable),
      variable2: keep(block.variable2),
      // Un indicateur sur une colonne retirée disparaît du rapport.
      ...(block.kpis ? { kpis: block.kpis.filter((kpi) => !kpi.variable || kept.has(kpi.variable)) } : {}),
    })),
  };
  return { ...project, codebook, report };
}

/** Index des lignes du résultat à exporter (aucune ligne matérialisée). */
export function rowsForExport(project: Project, mode: "treated" | "compliant") {
  return mode === "compliant" ? compliantIndices(project.clean) : allIndices(project.clean);
}

export function downloadDataset(
  project: Project,
  mode: "treated" | "compliant",
  format: "csv" | "xlsx",
) {
  const columns = datasetColumns(project);
  const indices = rowsForExport(project, mode);
  const suffix = mode === "compliant" ? "conforme" : "traite";
  const base = `${project.dataset.name}_${suffix}`;
  if (format === "xlsx") {
    downloadBlob(`${base}.xlsx`, tableToXlsx(project.clean.table, indices, columns));
  } else {
    downloadText(`${base}.csv`, tableToCsvParts(project.clean.table, indices, columns), "text/csv");
  }
  return { filename: `${base}.${format}`, rows: indices.length };
}
