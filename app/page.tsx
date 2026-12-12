"use client";

import Link from "next/link";
import {
  BarChart3,
  Code2,
  Database,
  FileCheck2,
  Globe,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/layout/marketing-header";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { tr } from "@/lib/i18n";

function modules() {
  return [
    {
      icon: Upload,
      title: tr("Import des dépistages", "Screening data import"),
      text: tr(
        "Fichier CSV / Excel, ou réponses récupérées directement depuis KoboToolbox et ODK Central : âge (mois), sexe, poids, taille, PB et œdèmes reconnus.",
        "CSV / Excel files, or answers pulled directly from KoboToolbox and ODK Central: age (months), sex, weight, height, MUAC and oedema are recognised.",
      ),
    },
    {
      icon: Database,
      title: tr("Plages 6–59 mois", "6–59 month ranges"),
      text: tr(
        "Plages plausibles par défaut (poids, taille, PB), codes 99 / 999 repérés, un PB de 88 mm gardé comme vraie mesure.",
        "Plausible ranges by default (weight, height, MUAC), 99 / 999 codes detected, an 88 mm MUAC kept as a real measurement.",
      ),
    },
    {
      icon: SlidersHorizontal,
      title: tr("Z-scores OMS & statut CMAM", "WHO z-scores & CMAM status"),
      text: tr(
        "HAZ, WAZ, WHZ (OMS 2006) et statut MAS / MAM calculés automatiquement : PB < 115 mm, WHZ < −3 ou œdèmes.",
        "HAZ, WAZ, WHZ (WHO 2006) and SAM / MAM status computed automatically: MUAC < 115 mm, WHZ < −3 or oedema.",
      ),
    },
    {
      icon: BarChart3,
      title: tr("Exploration des données", "Data exploration"),
      text: tr(
        "Complétude, distribution du WHZ, statut nutritionnel par sexe ou par village, doublons d'enfants.",
        "Completeness, WHZ distribution, nutritional status by sex or village, duplicate children.",
      ),
    },
    {
      icon: Code2,
      title: "Open Science",
      text: tr(
        "Le même nettoyage écrit en R tidyverse, Stata .do, Python pandas et SPSS.",
        "The same cleaning written in R tidyverse, Stata .do, Python pandas and SPSS.",
      ),
    },
    {
      icon: FileCheck2,
      title: tr("Rapports & exports", "Reports & exports"),
      text: tr(
        "Rapport nutritionnel (prévalences MAS / MAM) en Word, PowerPoint, Excel ou PDF avec graphiques, et tableau nettoyé.",
        "Nutrition report (SAM / MAM prevalence) in Word, PowerPoint, Excel or PDF with charts, plus the cleaned table.",
      ),
    },
  ];
}

export default function HomePage() {
  const steps = [
    ["1", tr("Importer", "Import"), tr("Déposez un fichier, connectez KoboToolbox / ODK, ou partez du projet démo.", "Upload a file, connect KoboToolbox / ODK, or start from the demo project.")],
    ["2", tr("Vérifier", "Check"), tr("Mesures, unités, codes manquants et plages 6–59 mois sont détectés.", "Measurements, units, missing-value codes and 6–59 month ranges are detected.")],
    ["3", tr("Classer", "Classify"), tr("Z-scores OMS et statut MAS / MAM calculés ; ajustez les règles au besoin.", "WHO z-scores and SAM / MAM status computed; adjust the rules if needed.")],
    ["4", tr("Publier", "Publish"), tr("Exportez le tableau nettoyé, le rapport nutritionnel et le script R, Stata, Python ou SPSS.", "Export the cleaned table, the nutrition report and the R, Stata, Python or SPSS script.")],
  ];
  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <main>
        <section className="relative overflow-hidden">
          <div className="bg-grid pointer-events-none absolute inset-0 opacity-40" />
          <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
            <div className="space-y-6">
              <Badge tone="cyan">
                {tr("Malnutrition infantile · 6–59 mois · OMS / CMAM", "Child malnutrition · 6–59 months · WHO / CMAM")}
              </Badge>
              <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-5xl">
                {tr(
                  "Des données de dépistage nutritionnel propres, sans écrire de code.",
                  "Clean nutrition screening data, without writing code.",
                )}
              </h1>
              <p className="max-w-xl text-lg leading-8 text-muted-foreground">
                {tr(
                  "DataClira importe vos mesures d'enfants de 6 à 59 mois, repère les erreurs de saisie, calcule les z-scores OMS et le statut MAS / MAM, puis génère le rapport et le script reproductible. Sans compte : tout reste dans votre navigateur.",
                  "DataClira imports measurements of children aged 6 to 59 months, spots data-entry errors, computes WHO z-scores and SAM / MAM status, then produces the report and a reproducible script. No account: everything stays in your browser.",
                )}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild tip={tr("Ouvrir l'application tout de suite ; vos données restent sur cet ordinateur", "Open the app right away; your data stays on this computer")} size="lg" variant="accent">
                  <Link href="/app">{tr("Essayer sans compte", "Try without an account")}</Link>
                </Button>
                <Button asChild tip={tr("Créer un projet à partir d'un fichier, de KoboToolbox ou d'ODK Central", "Create a project from a file, KoboToolbox or ODK Central")} size="lg" variant="outline">
                  <Link href="/app/onboarding">{tr("Importer des données", "Import data")}</Link>
                </Button>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-emerald-500" />{" "}
                  {tr("Sauvegarde locale · pas de compte", "Saved locally · no account")}
                </span>
                <span className="flex items-center gap-1.5">
                  <Globe className="size-4 text-indigo-400" /> CSV · Excel · KoboToolbox · ODK Central
                </span>
              </div>
            </div>
            <Card className="space-y-4 p-6">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">{tr("Workbench — aperçu", "Workbench — preview")}</p>
                <Badge>v2.5 Open Science</Badge>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  [tr("Enfants", "Children"), "16"],
                  [tr("MAS", "SAM"), "4"],
                  [tr("MAM", "MAM"), "2"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border bg-background p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
                    <p className="text-2xl font-black text-cyan-500">{value}</p>
                  </div>
                ))}
              </div>
              <div className="space-y-3">
                {[
                  ["age_mois", 94],
                  ["poids_kg", 100],
                  ["pb_mm", 94],
                ].map(([name, pct]) => (
                  <div key={String(name)} className="space-y-1">
                    <div className="flex justify-between font-mono text-xs">
                      <span>{name}</span>
                      <span className="text-emerald-500">
                        {pct}% {tr("complétude", "complete")}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-cyan-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "Le projet démo contient un âge codé 99, un PB codé 999, un poids saisi en grammes, une taille aberrante, un enfant de 72 mois et un doublon.",
                  "The demo project contains an age coded 99, a MUAC coded 999, a weight entered in grams, an outlying height, a 72-month-old child and a duplicate.",
                )}
              </p>
            </Card>
          </div>
        </section>

        <section id="modules" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-500">
            {tr("Modules sans code", "No-code modules")}
          </p>
          <h2 className="mt-2 text-3xl font-black">
            {tr("Du dépistage au rapport, guidé pas à pas.", "From screening to report, step by step.")}
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules().map((module) => (
              <Card key={module.title} className="p-5">
                <module.icon className="mb-3 size-5 text-cyan-500" />
                <h3 className="font-bold">{module.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{module.text}</p>
              </Card>
            ))}
          </div>
        </section>

        <section id="workflow" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <Card className="grid gap-6 p-8 lg:grid-cols-4">
            {steps.map(([step, title, text]) => (
              <div key={step}>
                <p className="font-mono text-cyan-500">{step}</p>
                <h3 className="mt-1 font-bold">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </Card>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
