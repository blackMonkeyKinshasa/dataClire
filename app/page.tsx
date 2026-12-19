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
      title: tr("Import et collecte", "Import and collection"),
      text: tr(
        "Fichier CSV / Excel, réponses récupérées depuis KoboToolbox et ODK Central, ou votre propre collecte sur les téléphones des enquêteurs, même hors ligne.",
        "CSV / Excel files, answers pulled from KoboToolbox and ODK Central, or your own collection on enumerators' phones, even offline.",
      ),
    },
    {
      icon: Database,
      title: tr("Dictionnaire et contrôles", "Codebook and checks"),
      text: tr(
        "Types, unités, plages plausibles, codes manquants (99, 999) et doublons repérés, avec des contrôles adaptés à votre type de recherche.",
        "Types, units, plausible ranges, missing-value codes (99, 999) and duplicates detected, with checks suited to your kind of research.",
      ),
    },
    {
      icon: SlidersHorizontal,
      title: tr("Calculs par domaine", "Domain calculations"),
      text: tr(
        "Recodages, regroupements et formules libres pour toute étude ; modules spécialisés, comme les z-scores OMS 2006 et le statut MAS / MAM en nutrition.",
        "Recoding, grouping and free formulas for any study; specialised modules, such as WHO 2006 z-scores and SAM / MAM status in nutrition.",
      ),
    },
    {
      icon: BarChart3,
      title: tr("Exploration des données", "Data exploration"),
      text: tr(
        "Complétude, distributions, tableaux croisés et lecture automatique des graphiques.",
        "Completeness, distributions, cross-tabulations and automatic reading of the charts.",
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
        "Rapport en Word, PowerPoint, Excel ou PDF, avec graphiques et indicateurs au choix, et tableau nettoyé.",
        "Report in Word, PowerPoint, Excel or PDF, with charts and the indicators you choose, plus the cleaned table.",
      ),
    },
  ];
}

export default function HomePage() {
  const steps = [
    ["1", tr("Importer", "Import"), tr("Déposez un fichier, connectez KoboToolbox / ODK, ou partez du projet démo.", "Upload a file, connect KoboToolbox / ODK, or start from the demo project.")],
    ["2", tr("Vérifier", "Check"), tr("Types, unités, codes manquants, valeurs hors plage et doublons sont détectés.", "Types, units, missing-value codes, out-of-range values and duplicates are detected.")],
    ["3", tr("Transformer", "Transform"), tr("Recodez, regroupez, calculez de nouvelles variables ; ajustez les règles au besoin.", "Recode, group, compute new variables; adjust the rules if needed.")],
    ["4", tr("Publier", "Publish"), tr("Exportez le tableau nettoyé, le rapport et le script R, Stata, Python ou SPSS.", "Export the cleaned table, the report and the R, Stata, Python or SPSS script.")],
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
                {tr("Enquêtes · Essais cliniques · Laboratoire · Nutrition", "Surveys · Clinical trials · Laboratory · Nutrition")}
              </Badge>
              <h1 className="text-4xl font-semibold text-foreground sm:text-5xl">
                {tr(
                  "Des données de recherche propres, sans écrire de code.",
                  "Clean research data, without writing code.",
                )}
              </h1>
              <p className="max-w-xl text-lg leading-8 text-muted-foreground">
                {tr(
                  "DataClira collecte ou importe les données de votre étude, repère les erreurs de saisie, applique les contrôles et calculs propres à votre domaine, puis génère le rapport et le script reproductible. Sans compte : tout reste dans votre navigateur.",
                  "DataClira collects or imports your study data, spots data-entry errors, applies the checks and calculations of your field, then produces the report and a reproducible script. No account: everything stays in your browser.",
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
                  <Globe className="size-4 text-indigo-400" /> CSV · Excel · KoboToolbox · ODK · {tr("collecte terrain", "field collection")}
                </span>
              </div>
            </div>
            <Card className="space-y-4 p-6">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{tr("Workbench — aperçu", "Workbench — preview")}</p>
                <Badge>v2.5 Open Science</Badge>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  [tr("Enfants", "Children"), "16"],
                  [tr("MAS", "SAM"), "4"],
                  [tr("MAM", "MAM"), "2"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border bg-background p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
                    <p className="text-2xl font-semibold text-cyan-500">{value}</p>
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
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-500">
            {tr("Modules sans code", "No-code modules")}
          </p>
          <h2 className="mt-2 text-3xl font-semibold">
            {tr("De la collecte au rapport, guidé pas à pas.", "From collection to report, step by step.")}
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules().map((module) => (
              <Card key={module.title} className="p-5">
                <module.icon className="mb-3 size-5 text-cyan-500" />
                <h3 className="font-semibold">{module.title}</h3>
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
                <h3 className="mt-1 font-semibold">{title}</h3>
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
