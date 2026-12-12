"use client";

import { useEffect, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldHelp } from "@/components/ui/field-help";
import { HELP } from "@/lib/help/copy";
import { researchTypeMeta } from "@/lib/engine/research-types";
import { cn } from "@/lib/utils";
import type { Project, WorkbenchTab } from "@/types";

/** Préférence d'affichage, propre au navigateur (hors projet persisté). */
const HIDDEN_KEY = "dataclira.guide.hidden";
const visitedKey = (projectId: string) => `dataclira.guide.visited.${projectId}`;

type Step = { tab: WorkbenchTab; title: string; text: string; action: string };

function steps(project: Project): Step[] {
  const anomalies = project.clean.anomalyTotal;
  const research = researchTypeMeta(project.researchType);
  return [
    {
      tab: "codebook",
      title: "Vérifier le dictionnaire",
      text: "DataClira a deviné le nom, le type et les limites de chaque colonne. Vérifiez surtout les unités : âge en mois, PB en mm, poids en kg.",
      action: "Ouvrir le dictionnaire",
    },
    {
      tab: "data",
      title: "Regarder les erreurs trouvées",
      text:
        anomalies > 0
          ? `${anomalies.toLocaleString("fr-FR")} valeur(s) à vérifier. Les cases colorées posent problème : passez la souris dessus pour savoir pourquoi.`
          : "Aucune erreur trouvée pour l'instant. Le tableau montre chaque ligne après nettoyage.",
      action: "Voir le tableau",
    },
    {
      tab: "rules",
      title: "Ajouter ou ajuster les contrôles",
      text: `Des contrôles sont déjà en place. Les moteurs recommandés pour « ${research.label} » sont en haut du catalogue. Vous pouvez aussi créer votre propre règle.`,
      action: "Voir les contrôles",
    },
    {
      tab: "report",
      title: "Préparer le rapport",
      text: "Chiffres clés, graphiques et tableaux sont déjà proposés. Ajoutez votre interprétation, puis exportez en Word, PowerPoint ou PDF.",
      action: "Ouvrir le rapport",
    },
    {
      tab: "export",
      title: "Télécharger le tableau propre",
      text: "Récupérez le fichier nettoyé (CSV ou Excel) et le dictionnaire. Le code R, Stata, Python ou SPSS est dans l'onglet « Traducteur code ».",
      action: "Aller à l'export",
    },
  ];
}

function readVisited(projectId: string): WorkbenchTab[] {
  try {
    return JSON.parse(localStorage.getItem(visitedKey(projectId)) ?? "[]") as WorkbenchTab[];
  } catch {
    return [];
  }
}

/** Guide « Par où commencer ? » : les étapes conseillées, cochées au fur et à mesure. */
export function StartGuide({
  project,
  tab,
  onOpenTab,
  hidden,
  onHide,
}: {
  project: Project;
  tab: WorkbenchTab;
  onOpenTab: (tab: WorkbenchTab) => void;
  hidden: boolean;
  onHide: () => void;
}) {
  const [visited, setVisited] = useState<WorkbenchTab[]>([]);

  useEffect(() => {
    // Onglets déjà ouverts, mémorisés par projet. localStorage n'existe qu'après le montage.
    const stored = readVisited(project.id);
    const next = stored.includes(tab) ? stored : [...stored, tab];
    try {
      localStorage.setItem(visitedKey(project.id), JSON.stringify(next));
    } catch {
      // Stockage indisponible : le guide reste utilisable sans mémoire.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisited(next);
  }, [tab, project.id]);

  if (hidden) return null;
  const list = steps(project);
  const done = (step: Step) =>
    step.tab === "export" ? project.exportHistory.length > 0 || visited.includes("export") : visited.includes(step.tab);
  const doneCount = list.filter(done).length;
  const next = list.find((step) => !done(step));

  return (
    <section
      aria-labelledby="start-guide-title"
      className="no-print rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="start-guide-title" className="flex items-center gap-1 text-sm font-bold">
            Par où commencer ?
            <FieldHelp text={HELP.guide.intro} label="Aide du guide" side="bottom" />
          </h2>
          <p className="text-xs text-muted-foreground">
            {doneCount === list.length
              ? "Toutes les étapes ont été vues. Vous pouvez masquer ce guide."
              : `${doneCount} étape(s) sur ${list.length} déjà vue(s). Le bouton en couleur indique la prochaine.`}
          </p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onHide} aria-label="Masquer le guide">
          <X className="size-4" />
          Masquer
        </Button>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {list.map((step, index) => {
          const isDone = done(step);
          const isNext = step === next;
          return (
            <li
              key={step.tab}
              className={cn(
                "flex flex-col gap-2 rounded-xl border bg-background/70 p-3",
                isNext ? "border-cyan-500/60 shadow-sm" : "border-border",
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold",
                    isDone
                      ? "border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500"
                      : isNext
                        ? "border-cyan-600 text-cyan-700 dark:text-cyan-300"
                        : "border-border text-muted-foreground",
                  )}
                  aria-hidden
                >
                  {isDone ? <Check className="size-3.5" /> : index + 1}
                </span>
                <h3 className="text-xs font-bold">
                  {step.title}
                  {isDone && <span className="sr-only"> (vu)</span>}
                </h3>
              </div>
              <p className="flex-1 text-xs leading-relaxed text-muted-foreground">{step.text}</p>
              <Button
                type="button"
                size="sm"
                variant={isNext ? "accent" : "outline"}
                onClick={() => onOpenTab(step.tab)}
                className="self-start"
              >
                {step.action}
                <ChevronRight className="size-3.5" />
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function useGuideHidden() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHidden(localStorage.getItem(HIDDEN_KEY) === "1");
    } catch {
      // ignore
    }
  }, []);
  function update(value: boolean) {
    setHidden(value);
    try {
      localStorage.setItem(HIDDEN_KEY, value ? "1" : "0");
    } catch {
      // ignore
    }
  }
  return [hidden, update] as const;
}
