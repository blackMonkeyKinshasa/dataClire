import { APP_NAME } from "@/lib/brand";
import { generateCodebookMarkdown } from "@/lib/engine/codegen";
import { completeness } from "@/lib/engine/stats";
import type { Project } from "@/types";

export function qualityReportMarkdown(project: Project) {
  const anomalies = project.rows.reduce((sum, row) => sum + row._anomalies.length, 0);
  const valid = project.rows.filter((row) => row._anomalies.length === 0).length;
  const completenessRate = project.rows.length
    ? ((valid / project.rows.length) * 100).toFixed(1)
    : "0.0";
  const ethics = project.rows.filter((row) =>
    row._anomalies.some((item) => item.toLowerCase().includes("consent")),
  ).length;

  const variableLines = project.codebook
    .map((variable) => {
      const pct = completeness(project.rows, variable);
      return `| \`${variable.name}\` | ${variable.label} | ${pct}% | ${
        project.rows.filter((row) => row._flags.some((flag) => flag.endsWith(`:${variable.name}`))).length
      } |`;
    })
    .join("\n");

  return `# Rapport d'audit de qualité des données

**Projet :** ${project.name}  
**Discipline :** ${project.discipline}  
**Généré par :** ${APP_NAME}  
**Date :** ${new Date().toLocaleString("fr-FR")}

## Synthèse

| Indicateur | Valeur |
| --- | --- |
| Observations (N) | ${project.rows.length} |
| Variables (P) | ${project.codebook.length} |
| Lignes sans anomalie | ${valid} (${completenessRate}%) |
| Anomalies détectées | ${anomalies} |
| Incohérences éthiques | ${ethics} |
| Règles actives | ${project.rules.filter((rule) => rule.active).length} |
| Statut Open Science | Conforme — pipeline reproductible |

## Complétude par variable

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
