import { Card } from "@/components/ui/card";
import type { Project } from "@/types";

export function KpiStrip({ project }: { project: Project }) {
  const totalRows = project.rows.length;
  const totalVars = project.codebook.length;
  const totalAnomalies = project.rows.reduce((sum, row) => sum + row._anomalies.length, 0);
  const validRows = project.rows.filter((row) => row._anomalies.length === 0).length;
  const completenessRate = totalRows ? ((validRows / totalRows) * 100).toFixed(1) : "0.0";
  const items = [
    { label: "Observations (N)", value: totalRows, hint: "Lignes après pipeline", tone: "text-foreground" },
    { label: "Variables (P)", value: totalVars, hint: "Colonnes dictionnaire", tone: "text-cyan-500" },
    { label: "Complétude globale", value: `${completenessRate}%`, hint: "Lignes sans anomalie", tone: "text-emerald-500" },
    { label: "Anomalies détectées", value: totalAnomalies, hint: "Outliers & sentinelles", tone: "text-amber-500" },
    {
      label: "Règles actives",
      value: project.rules.filter((rule) => rule.active).length,
      hint: "Pipeline de nettoyage",
      tone: "text-indigo-400",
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
