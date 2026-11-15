import { Card } from "@/components/ui/card";
import { completeness } from "@/lib/engine/stats";
import type { Project } from "@/types";

export function KpiStrip({ project }: { project: Project }) {
  const totalRows = project.rows.length;
  const totalVars = project.codebook.length;
  const totalAnomalies = project.rows.reduce((sum, row) => sum + row._anomalies.length, 0);
  const cleanRows = project.rows.filter((row) => row._anomalies.length === 0).length;
  const meanCompleteness = totalVars
    ? Math.round(
        project.codebook.reduce((sum, variable) => sum + completeness(project.rows, variable), 0) /
          totalVars,
      )
    : 0;
  const items = [
    { label: "Observations (N)", value: totalRows, hint: "Lignes après pipeline", tone: "text-foreground" },
    { label: "Variables (P)", value: totalVars, hint: "Colonnes dictionnaire", tone: "text-cyan-500" },
    {
      label: "Complétude moyenne",
      value: `${meanCompleteness}%`,
      hint: "Moyenne du remplissage des variables",
      tone: meanCompleteness < 80 ? "text-amber-500" : "text-emerald-500",
    },
    {
      label: "Lignes sans anomalie",
      value: `${totalRows ? ((cleanRows / totalRows) * 100).toFixed(1) : "0.0"}%`,
      hint: `${cleanRows.toLocaleString("fr-FR")} / ${totalRows.toLocaleString("fr-FR")} lignes`,
      tone: "text-emerald-500",
    },
    {
      label: "Anomalies détectées",
      value: totalAnomalies,
      hint: "Uniquement si une règle active les signale",
      tone: "text-amber-500",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {items.map((item) => (
        <Card key={item.label} className="p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
          <p className={`mt-1 text-2xl font-black ${item.tone}`}>{item.value}</p>
          <p className="text-[10px] text-muted-foreground">{item.hint}</p>
        </Card>
      ))}
    </div>
  );
}
