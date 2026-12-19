"use client";

import { useMemo } from "react";
import { completeness } from "@/lib/engine/stats";
import { cn } from "@/lib/utils";
import type { Project } from "@/types";
import { formatNumber, tr } from "@/lib/i18n";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { CollapseToggle, usePersistentOpen } from "@/components/ui/collapsible";
import { TruncatedText } from "@/components/ui/truncated-text";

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

const fr = (value: number) => formatNumber(value);

/**
 * Indicateurs de qualité en une seule bande (et non cinq cartes identiques).
 * L'état est toujours dit en texte (« correct », « à surveiller »), pas seulement en couleur.
 */
export function KpiStrip({ project }: { project: Project }) {
  const { clean: result, codebook } = project;
  const [open, setOpen] = usePersistentOpen("kpi-strip");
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
    good: tr("correct", "good"),
    warn: tr("à surveiller", "to watch"),
    bad: tr("insuffisant", "too low"),
    neutral: "",
  };

  const items: Array<{
    label: string;
    value: string;
    hint: string;
    help: string;
    tone: Tone;
    bar?: number;
  }> = [
    {
      label: tr("Observations", "Records"),
      value: fr(stats.totalRows),
      hint: dropped
        ? tr(`${fr(dropped)} exclue(s) par les règles`, `${fr(dropped)} excluded by the rules`)
        : tr("Toutes les lignes conservées", "All rows kept"),
      help: HELP.kpi.rows,
      tone: "neutral",
    },
    {
      label: "Variables",
      value: fr(stats.totalVars),
      hint: tr("Colonnes du dictionnaire", "Dictionary columns"),
      help: HELP.kpi.variables,
      tone: "neutral",
    },
    {
      label: tr("Complétude moyenne", "Average completeness"),
      value: tr(`${stats.meanCompleteness} %`, `${stats.meanCompleteness}%`),
      hint: tr(`Remplissage ${verdict[completenessTone]}`, `Completeness ${verdict[completenessTone]}`),
      help: HELP.kpi.completeness,
      tone: completenessTone,
      bar: stats.meanCompleteness,
    },
    {
      label: tr("Lignes sans anomalie", "Rows without issues"),
      value: tr(
        `${formatNumber(stats.cleanShare, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`,
        `${formatNumber(stats.cleanShare, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`,
      ),
      hint: `${fr(stats.clean)} / ${fr(stats.totalRows)} · ${verdict[cleanTone]}`,
      help: HELP.kpi.clean,
      tone: cleanTone,
      bar: stats.cleanShare,
    },
    {
      label: tr("Anomalies ouvertes", "Open issues"),
      value: fr(stats.anomalies),
      hint: stats.anomalies
        ? tr("Signalées par les règles actives", "Flagged by the active rules")
        : tr("Aucune règle ne signale de problème", "No rule flags a problem"),
      help: HELP.kpi.anomalies,
      tone: stats.anomalies ? "warn" : "good",
    },
  ];

  if (!open) {
    // Replié : les cinq chiffres sur une seule ligne, l'état toujours dit en couleur ET en texte.
    return (
      <section
        aria-label={tr("Indicateurs de qualité du jeu de données", "Dataset quality indicators")}
        className="flex items-center gap-2 rounded-2xl border border-border bg-card py-1.5 pr-1.5 pl-4"
      >
        <ul id="kpi-strip-body" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-1 text-xs">
          {items.map((item) => (
            <li key={item.label} className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-muted-foreground">{item.label}</span>
              <span className={cn("font-mono font-semibold tabular-nums", TONE_TEXT[item.tone])}>{item.value}</span>
            </li>
          ))}
        </ul>
        <CollapseToggle
          open={false}
          onToggle={() => setOpen(true)}
          controls="kpi-strip-body"
          name={tr("les chiffres clés", "the key figures")}
          iconOnly
        />
      </section>
    );
  }

  return (
    <section
      aria-label={tr("Indicateurs de qualité du jeu de données", "Dataset quality indicators")}
      className="relative grid grid-cols-2 overflow-hidden rounded-2xl border border-border bg-card sm:grid-cols-3 lg:grid-cols-5"
      id="kpi-strip-body"
    >
      <CollapseToggle
        open
        onToggle={() => setOpen(false)}
        controls="kpi-strip-body"
        name={tr("les chiffres clés", "the key figures")}
        iconOnly
        className="absolute right-2 bottom-2"
      />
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
          <p
            className={cn(
              "flex items-center gap-1 text-xs font-semibold text-muted-foreground",

            )}
          >
            {item.label}
            <FieldHelp text={item.help} label={tr(`Aide : ${item.label}`, `Help: ${item.label}`)} side="bottom" />
          </p>
          <p className={cn("mt-1 font-mono text-2xl font-semibold tabular-nums", TONE_TEXT[item.tone])}>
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
          <TruncatedText
            text={item.hint}
            className={cn(
              "mt-1.5 text-xs text-muted-foreground",
              // Place du bouton « replier » en bas à droite de la dernière case.
              index === items.length - 1 && "pr-8",
            )}
          />
        </div>
      ))}
    </section>
  );
}
