import { compliantRows, toCsv, toXlsx } from "@/lib/engine/parse";
import { downloadBlob, downloadText } from "@/lib/utils";
import type { Project } from "@/types";

export function datasetColumns(project: Project) {
  return project.codebook.map((variable) => variable.name);
}

export function rowsForExport(project: Project, mode: "treated" | "compliant") {
  return mode === "compliant" ? compliantRows(project.rows) : project.rows;
}

export function downloadDataset(
  project: Project,
  mode: "treated" | "compliant",
  format: "csv" | "xlsx",
) {
  const columns = datasetColumns(project);
  const rows = rowsForExport(project, mode);
  const suffix = mode === "compliant" ? "conforme" : "traite";
  const base = `${project.dataset.name}_${suffix}`;
  if (format === "xlsx") {
    downloadBlob(`${base}.xlsx`, toXlsx(rows, columns));
  } else {
    downloadText(`${base}.csv`, toCsv(rows, columns), "text/csv");
  }
  return { filename: `${base}.${format}`, rows: rows.length };
}
