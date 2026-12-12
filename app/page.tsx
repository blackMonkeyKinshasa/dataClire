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

const modules = [
  {
    icon: Upload,
    title: "Import des dépistages",
    text: "CSV/Excel de KoboToolbox, ODK, SMART ou registres CMAM : âge (mois), sexe, poids, taille, PB et œdèmes reconnus.",
  },
  {
    icon: Database,
    title: "Plages 6–59 mois",
    text: "Plages plausibles par défaut (poids, taille, PB), codes 99 / 999 repérés, un PB de 88 mm gardé comme vraie mesure.",
  },
  {
    icon: SlidersHorizontal,
    title: "Z-scores OMS & statut CMAM",
    text: "HAZ, WAZ, WHZ (OMS 2006) et statut MAS / MAM calculés automatiquement : PB < 115 mm, WHZ < −3 ou œdèmes.",
  },
  {
    icon: BarChart3,
    title: "Laboratoire EDA",
    text: "Complétude, distribution du WHZ, statut nutritionnel par sexe ou par village, doublons d'enfants.",
  },
  {
    icon: Code2,
    title: "Open Science",
    text: "Traduction temps réel vers R tidyverse, Stata .do, Python pandas et SPSS.",
  },
  {
    icon: FileCheck2,
    title: "Rapports & exports",
    text: "Rapport nutritionnel (prévalences MAS / MAM), audit de qualité et tableau nettoyé multi-formats.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <main>
        <section className="relative overflow-hidden">
          <div className="bg-grid pointer-events-none absolute inset-0 opacity-40" />
          <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
            <div className="space-y-6">
              <Badge tone="cyan">Malnutrition infantile · 6–59 mois · OMS / CMAM</Badge>
              <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-5xl">
                Des données de dépistage nutritionnel propres, sans écrire de code.
              </h1>
              <p className="max-w-xl text-lg leading-8 text-muted-foreground">
                DataClira importe vos mesures d&apos;enfants de 6 à 59 mois, repère les erreurs de
                saisie, calcule les z-scores OMS et le statut MAS / MAM, puis génère le rapport et le
                script reproductible. Sans compte : tout reste dans votre navigateur.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild size="lg" variant="accent">
                  <Link href="/app">Essayer sans compte</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/app/onboarding">Importer un fichier</Link>
                </Button>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-emerald-500" /> Sauvegarde locale · pas de compte
                </span>
                <span className="flex items-center gap-1.5">
                  <Globe className="size-4 text-indigo-400" /> CSV · Excel · démo de dépistage
                </span>
              </div>
            </div>
            <Card className="space-y-4 p-6">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">Workbench — aperçu live</p>
                <Badge>v2.5 Open Science</Badge>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  ["Enfants", "16"],
                  ["MAS", "4"],
                  ["MAM", "2"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border bg-background p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {label}
                    </p>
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
                      <span className="text-emerald-500">{pct}% complétude</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-cyan-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Le projet démo contient un âge codé 99, un PB codé 999, un poids saisi en grammes, une
                taille aberrante, un enfant de 72 mois et un doublon.
              </p>
            </Card>
          </div>
        </section>

        <section id="modules" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-500">Modules no-code</p>
          <h2 className="mt-2 text-3xl font-black">Du dépistage au rapport, guidé pas à pas.</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules.map((module) => (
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
            {[
              ["1", "Importer", "Déposez un fichier de dépistage ou partez du projet démo."],
              ["2", "Vérifier", "Mesures, unités, codes manquants et plages 6–59 mois sont détectés."],
              ["3", "Classer", "Z-scores OMS et statut MAS / MAM calculés ; ajustez les règles au besoin."],
              ["4", "Publier", "Exportez le tableau nettoyé, le rapport nutritionnel et le script R, Stata, Python ou SPSS."],
            ].map(([step, title, text]) => (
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
