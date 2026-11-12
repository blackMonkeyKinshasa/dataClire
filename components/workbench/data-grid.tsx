"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, Download, Search, Sparkles, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadDataset } from "@/lib/engine/dataset-export";
import { applyRecommendedTreatments, scanOutliers } from "@/lib/store/app-store";
import type { DataRow, Project } from "@/types";

export function DataGrid({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const [query, setQuery] = useState("");
  const [anomaliesOnly, setAnomaliesOnly] = useState(false);
  const columns = project.codebook.map((variable) => variable.name);
  const remaining = project.rows.filter((row) => row._anomalies.length > 0);
  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    return project.rows.filter((row) => {
      if (anomaliesOnly && row._anomalies.length === 0) return false;
      if (!needle) return true;
      return columns.some((column) => String(row[column] ?? "").toLowerCase().includes(needle));
    });
  }, [project.rows, columns, query, anomaliesOnly]);

  function treatAll() {
    const next = applyRecommendedTreatments(project);
    onChange(next);
    const left = next.rows.filter((row) => row._anomalies.length > 0).length;
    toast.success(
      left
        ? `Traitement appliqué. ${left} anomalie(s) encore signalée(s).`
        : "Toutes les incohérences ont été traitées. Vous pouvez extraire le fichier.",
    );
  }

  function exportClean(format: "csv" | "xlsx") {
    const remainingNow = project.rows.filter((row) => row._anomalies.length > 0).length;
    const mode = remainingNow ? "treated" : "compliant";
    const result = downloadDataset(project, mode, format);
    toast.success(`${result.filename} téléchargé (${result.rows} lignes).`);
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">Incohérences du fichier importé</h3>
            <p className="text-xs text-muted-foreground">
              {remaining.length
                ? `${remaining.length} ligne(s) encore à traiter. Le traitement corrige les valeurs (NA, exclusion, dédoublonnage) avant l'export.`
                : "Aucune anomalie restante. Le dataset est prêt à extraire."}
            </p>
          </div>
          <Badge tone={remaining.length ? "amber" : "emerald"}>
            {remaining.length ? `${remaining.length} à traiter` : "Prêt à extraire"}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={treatAll} disabled={!remaining.length}>
            <Sparkles className="size-4" />
            Traiter les incohérences
          </Button>
          <Button variant="outline" onClick={() => exportClean("csv")}>
            <Download className="size-4" />
            Extraire CSV
          </Button>
          <Button variant="outline" onClick={() => exportClean("xlsx")}>
            <Download className="size-4" />
            Extraire Excel
          </Button>
        </div>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Filtrer par identifiant, pays, valeur..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={anomaliesOnly ? "default" : "outline"}
            size="sm"
            onClick={() => setAnomaliesOnly((value) => !value)}
          >
            <AlertTriangle className="size-4" />
            Anomalies seulement
          </Button>
          <Button variant="outline" size="sm" onClick={() => onChange(scanOutliers(project))}>
            <Zap className="size-4 text-cyan-500" />
            Scanner outliers
          </Button>
        </div>
      </Card>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-background text-muted-foreground">
              <tr>
                {columns.map((column) => (
                  <th key={column} className="px-4 py-3.5 font-mono uppercase">
                    {column}
                  </th>
                ))}
                <th className="px-4 py-3.5">Anomalies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.map((row) => (
                <tr key={row._id} className="hover:bg-muted/40">
                  {columns.map((column) => (
                    <td
                      key={column}
                      className={`px-4 py-3 ${
                        isAlertCell(row, column) ? "font-bold text-amber-500" : ""
                      }`}
                    >
                      {formatCell(row[column])}
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    {row._anomalies.length ? (
                      <span className="flex items-center gap-1.5 text-[10px] text-amber-500">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        {row._anomalies[0]}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-500">
                        <Check className="size-3.5" /> Valide
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function formatCell(value: DataRow[string]) {
  if (Array.isArray(value)) return value.join(", ");
  if (value === null || value === undefined || value === "") return "NA";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  return String(value);
}

function isAlertCell(row: DataRow, column: string) {
  return row._anomalies.some((item) => item.includes(column)) || row._flags.some((flag) => flag.endsWith(`:${column}`) && row._anomalies.length > 0);
}
