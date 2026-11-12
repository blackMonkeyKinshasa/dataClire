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
    title: "Import & sources",
    text: "Glissez un CSV/Excel ou connectez KoboToolbox, ODK, REDCap et Qualtrics.",
  },
  {
    icon: Database,
    title: "Codebook visuel",
    text: "Types, libellés, sentinelles (-99, 999) et rôles métier sans une ligne de code.",
  },
  {
    icon: SlidersHorizontal,
    title: "Data Wrangler",
    text: "Outliers IQR/Z-score, doublons, filtres conditionnels et règles réversibles.",
  },
  {
    icon: BarChart3,
    title: "Laboratoire EDA",
    text: "Complétude, histogrammes, boîtes à moustaches et tableaux croisés instantanés.",
  },
  {
    icon: Code2,
    title: "Open Science",
    text: "Traduction temps réel vers R tidyverse, Stata .do, Python pandas et SPSS.",
  },
  {
    icon: FileCheck2,
    title: "Rapports & exports",
    text: "Audit de qualité Markdown/PDF et datasets propres multi-formats.",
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
              <Badge tone="cyan">No-code · local-first · science ouverte</Badge>
              <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-5xl">
                Le studio statistique visuel pour les données de terrain.
              </h1>
              <p className="max-w-xl text-lg leading-8 text-muted-foreground">
                DataClira permet d&apos;importer, auditer, nettoyer et documenter un jeu de
                données — puis de générer le script reproductible — sans compte et sans cloud
                obligatoire. Tout reste dans votre navigateur.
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
                  <Globe className="size-4 text-indigo-400" /> CSV · Excel · démo Kobo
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
                  ["N", "6"],
                  ["P", "11"],
                  ["Anomalies", "4"],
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
                  ["age", 67],
                  ["income_usd", 83],
                  ["consent_given", 83],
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
                Le projet démo contient déjà des sentinelles (-99), un âge hors plage, un outlier IQR
                et une incohérence de consentement.
              </p>
            </Card>
          </div>
        </section>

        <section id="modules" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-500">Modules no-code</p>
          <h2 className="mt-2 text-3xl font-black">Un atelier complet, guidé pas à pas.</h2>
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
              ["1", "Importer", "Déposez un fichier ou partez du projet démo Kobo."],
              ["2", "Documenter", "Le codebook infère types, sentinelles et rôles."],
              ["3", "Nettoyer", "Activez des règles visuelles. Les scripts se mettent à jour."],
              ["4", "Publier", "Exportez CSV, codebook, rapport d'audit et code reproductible."],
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
