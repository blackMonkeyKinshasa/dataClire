"use client";

import { useMemo } from "react";
import { completeness } from "@/lib/engine/stats";
import { cn } from "@/lib/utils";
import type { Project } from "@/types";

type Tone = "neutral" | "good" | "warn" | "bad";

const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-foreground",
  good: "text-emerald-700 dark:text-emerald-400",
  warn: "text-amber-700 dark:text-amber-400",
  bad: "text-rose-700 dark:text-rose-400",
};

const TONE_BAR: Record<Tone, string> = {
  neutral: "bg-cyan-600 dark:bg-cyan-400",
  good: "bg-emerald-600 dark:bg-emerald-400",
  warn: "bg-amber-600 dark:bg-amber-400",
  bad: "bg-rose-600 dark:bg-rose-400",
};

function shareTone(percent: number): Tone {
  if (percent >= 95) return "good";
  if (percent >= 80) return "warn";
  return "bad";
}

const fr = (value: number) => value.toLocaleString("fr-FR");

/**
 * Indicateurs de qualité en une seule bande (et non cinq cartes identiques).
 * L'état est toujours dit en texte (« correct », « à surveiller »), pas seulement en couleur.
 */
export function KpiStrip({ project }: { project: Project }) {
  const { clean: result, codebook } = project;
  const stats = useMemo(() => {
    // Compteurs précalculés par le worker ; complétude lue directement dans les colonnes.
    const totalRows = result.table.rowCount;
    const clean = totalRows - result.anomalyRows;
    const vars = codebook.length;
    const meanCompleteness = vars
      ? Math.round(
          codebook.reduce((sum, variable) => sum + completeness(result.table, variable), 0) / vars,
        )
      : 0;
    return {
      totalRows,
      totalVars: vars,
      anomalies: result.anomalyTotal,
      clean,
      cleanShare: totalRows ? (clean / totalRows) * 100 : 0,
      meanCompleteness,
    };
  }, [result, codebook]);

  const dropped = Math.max(0, project.raw.rowCount - stats.totalRows);
  const completenessTone = shareTone(stats.meanCompleteness);
  const cleanTone = shareTone(stats.cleanShare);
  const verdict: Record<Tone, string> = {
    good: "correct",
    warn: "à surveiller",
    bad: "insuffisant",
    neutral: "",
  };

  const items: Array<{
    label: string;
    value: string;
    hint: string;
    tone: Tone;
    bar?: number;
  }> = [
    {
      label: "Observations",
      value: fr(stats.totalRows),
      hint: dropped ? `${fr(dropped)} exclue(s) par les règles` : "Toutes les lignes conservées",
      tone: "neutral",
    },
    {
      label: "Variables",
      value: fr(stats.totalVars),
      hint: "Colonnes du dictionnaire",
      tone: "neutral",
    },
    {
      label: "Complétude moyenne",
      value: `${stats.meanCompleteness} %`,
      hint: `Remplissage ${verdict[completenessTone]}`,
      tone: completenessTone,
      bar: stats.meanCompleteness,
    },
    {
      label: "Lignes sans anomalie",
      value: `${stats.cleanShare.toFixed(1).replace(".", ",")} %`,
      hint: `${fr(stats.clean)} / ${fr(stats.totalRows)} · ${verdict[cleanTone]}`,
      tone: cleanTone,
      bar: stats.cleanShare,
    },
    {
      label: "Anomalies ouvertes",
      value: fr(stats.anomalies),
      hint: stats.anomalies ? "Signalées par les règles actives" : "Aucune règle ne signale de problème",
      tone: stats.anomalies ? "warn" : "good",
    },
  ];

  return (
    <section
      aria-label="Indicateurs de qualité du jeu de données"
      className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border bg-card sm:grid-cols-3 lg:grid-cols-5"
    >
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cn(
            "min-w-0 border-border p-4",
            // Séparateurs : verticaux entre colonnes, horizontaux entre lignes de la grille.
            "border-b lg:border-b-0",
            index > 0 && "lg:border-l",
            index === items.length - 1 && "col-span-2 border-b-0 sm:col-span-1",
          )}
        >
          <p className="text-xs font-semibold text-muted-foreground">{item.label}</p>
          <p className={cn("mt-1 font-mono text-2xl font-bold tabular-nums", TONE_TEXT[item.tone])}>
            {item.value}
          </p>
          {item.bar !== undefined && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className={cn("h-full rounded-full", TONE_BAR[item.tone])}
                style={{ width: `${Math.min(100, Math.max(0, item.bar))}%` }}
              />
            </div>
          )}
          <p className="mt-1.5 truncate text-xs text-muted-foreground" title={item.hint}>
            {item.hint}
          </p>
        </div>
      ))}
    </section>
  );
}
