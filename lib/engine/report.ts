import { APP_NAME } from "@/lib/brand";
import { generateCodebookMarkdown } from "@/lib/engine/codegen";
import { textBars } from "@/lib/engine/office-chart";
import { buildReportModel } from "@/lib/engine/report-export";
import { completeness } from "@/lib/engine/stats";
import type { Project } from "@/types";
import { countRowsWithMessage, cleanRowCount } from "@/lib/engine/result";

export function qualityReportMarkdown(project: Project) {
  const anomalies = project.clean.anomalyTotal;
  const valid = cleanRowCount(project.clean);
  const completenessRate = project.clean.table.rowCount
    ? ((valid / project.clean.table.rowCount) * 100).toFixed(1)
    : "0.0";
  const ethics = countRowsWithMessage(project.clean.anomalies, (item) => item.toLowerCase().includes("consent"));

  const variableLines = project.codebook
    .map((variable) => {
      const pct = completeness(project.clean.table, variable);
      return `| \`${variable.name}\` | ${variable.label} | ${pct}% | ${
        countRowsWithMessage(project.clean.flags, (flag) => flag.endsWith(`:${variable.name}`))
      } |`;
    })
    .join("\n");

  // Graphiques du rapport (mêmes données que Word / PowerPoint), en barres de texte.
  const charts = buildReportModel(project)
    .sections.filter((section) => section.chart && section.chart.series.length === 1)
    .map((section) => `### ${section.chart!.title}\n\n\`\`\`text\n${textBars(section.chart!)}\n\`\`\``)
    .join("\n\n");

  return `# Rapport d'audit de qualité des données

**Projet :** ${project.name}  
**Discipline :** ${project.discipline}  
**Généré par :** ${APP_NAME}  
**Date :** ${new Date().toLocaleString("fr-FR")}

## Synthèse

| Indicateur | Valeur |
| --- | --- |
| Observations (N) | ${project.clean.table.rowCount} |
| Variables (P) | ${project.codebook.length} |
| Lignes sans anomalie | ${valid} (${completenessRate}%) |
| Anomalies détectées | ${anomalies} |
| Incohérences éthiques | ${ethics} |
| Règles actives | ${project.rules.filter((rule) => rule.active).length} |
| Statut Open Science | Conforme — pipeline reproductible |

${charts ? `## Graphiques\n\n${charts}\n\n` : ""}## Complétude par variable

| Variable | Libellé | Complétude | Flags |
| --- | --- | --- | --- |
${variableLines}

${generateCodebookMarkdown(project.codebook)}

## Pipeline de nettoyage

${project.rules
  .filter((rule) => rule.active)
  .map((rule) => `- **${rule.id}** — ${rule.name} (\`${rule.targetVar}\`, action: ${rule.action})`)
  .join("\n")}

## Journal d'audit (provenance)

${project.auditLog
  .slice(0, 20)
  .map((entry) => `- ${entry.timestamp} — ${entry.user} — ${entry.action} (${entry.details})`)
  .join("\n")}

---
*Ce rapport est destiné aux comités de relecture, aux data managers et aux dépôts de science ouverte.*
`;
}
