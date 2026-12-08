import { tableToCsvParts, tableToXlsx } from "@/lib/engine/parse";
import { allIndices, compliantIndices } from "@/lib/engine/result";
import { downloadBlob, downloadText } from "@/lib/utils";
import type { Project } from "@/types";

export function datasetColumns(project: Project) {
  return project.codebook.map((variable) => variable.name);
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
