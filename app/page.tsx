"use client";

import Link from "next/link";
import { isSaasEnabled } from "@/lib/saas/mode";
import {
  BarChart3,
  Code2,
  Database,
  FileCheck2,
  Globe,
  LogIn,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/layout/marketing-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { tr } from "@/lib/i18n";
import { PricingPlans } from "@/components/pricing/pricing-plans";
import { HomeShowcase } from "@/components/home/showcase";
import { hasCloudAccount, isTrial } from "@/lib/auth/account";
import { useSiteUser } from "@/lib/auth/session";
import { moduleHref, type ModuleKey } from "@/lib/modules";

/**
 * Actions de l'accueil. Comptes activés : créer un compte ou se connecter d'abord, l'essai
 * sans compte reste proposé en lien. Personne de connecté sans comptes : studio local.
 */
function HeroActions() {
  const user = useSiteUser();
  if (isTrial(user)) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg" variant="accent" tip={tr("Compte gratuit : projets dans le cloud, équipe, collecte terrain, publications", "Free account: cloud projects, team, field collection, publications")}>
            <Link href="/login">{tr("Créer un compte gratuit", "Create a free account")}</Link>
          </Button>
          <Button asChild size="lg" variant="outline" tip={tr("Connexion par code e-mail ou Google", "Sign in with an email code or Google")}>
            <Link href="/login">
              <LogIn aria-hidden />
              {tr("Se connecter", "Sign in")}
            </Link>
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {tr("Juste pour voir ? ", "Just looking? ")}
          <Link href="/app" className="font-semibold text-cyan-700 underline-offset-4 hover:underline dark:text-cyan-400">
            {tr("Essayer sans compte", "Try without an account")}
          </Link>
          {tr(" : tout reste dans votre navigateur.", ": everything stays in your browser.")}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Button asChild tip={tr("Ouvrir la liste de vos projets", "Open your project list")} size="lg" variant="accent">
        <Link href="/app">{hasCloudAccount(user) ? tr("Ouvrir le studio", "Open the studio") : tr("Essayer sans compte", "Try without an account")}</Link>
      </Button>
      <Button asChild tip={tr("Créer un projet à partir d'un fichier, de KoboToolbox ou d'ODK Central", "Create a project from a file, KoboToolbox or ODK Central")} size="lg" variant="outline">
        <Link href="/app/onboarding">{tr("Importer des données", "Import data")}</Link>
      </Button>
    </div>
  );
}

function modules(): Array<{ key: ModuleKey; icon: LucideIcon; title: string; text: string }> {
  return [
    {
      key: "import",
      icon: Upload,
      title: tr("Import et collecte", "Import and collection"),
      text: tr(
        "Fichier CSV / Excel, réponses récupérées depuis KoboToolbox et ODK Central, ou votre propre collecte sur les téléphones des enquêteurs, même hors ligne.",
        "CSV / Excel files, answers pulled from KoboToolbox and ODK Central, or your own collection on enumerators' phones, even offline.",
      ),
    },
    {
      key: "dictionnaire",
      icon: Database,
      title: tr("Dictionnaire et contrôles", "Codebook and checks"),
      text: tr(
        "Types, unités, plages plausibles, codes manquants (99, 999) et doublons repérés, avec des contrôles adaptés à votre type de recherche.",
        "Types, units, plausible ranges, missing-value codes (99, 999) and duplicates detected, with checks suited to your kind of research.",
      ),
    },
    {
      key: "calculs",
      icon: SlidersHorizontal,
      title: tr("Calculs par domaine", "Domain calculations"),
      text: tr(
        "Recodages, regroupements et formules libres pour toute étude ; modules spécialisés, comme les z-scores OMS 2006 et le statut MAS / MAM en nutrition.",
        "Recoding, grouping and free formulas for any study; specialised modules, such as WHO 2006 z-scores and SAM / MAM status in nutrition.",
      ),
    },
    {
      key: "exploration",
      icon: BarChart3,
      title: tr("Exploration des données", "Data exploration"),
      text: tr(
        "Complétude, distributions, tableaux croisés et lecture automatique des graphiques.",
        "Completeness, distributions, cross-tabulations and automatic reading of the charts.",
      ),
    },
    {
      key: "scripts",
      icon: Code2,
      title: "Open Science",
      text: tr(
        "Le même nettoyage écrit en R tidyverse, Stata .do, Python pandas et SPSS.",
        "The same cleaning written in R tidyverse, Stata .do, Python pandas and SPSS.",
      ),
    },
    {
      key: "rapports",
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
  const signedOut = isTrial(useSiteUser());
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
        <section>
          <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
            <div className="space-y-6">
              <p className="text-sm font-medium text-cyan-700 dark:text-cyan-400">
                {tr("Enquêtes · Essais cliniques · Laboratoire · Nutrition", "Surveys · Clinical trials · Laboratory · Nutrition")}
              </p>
              <h1 className="text-4xl font-semibold text-foreground sm:text-5xl">
                {tr(
                  "Des données de recherche propres, sans écrire de code.",
                  "Clean research data, without writing code.",
                )}
              </h1>
              <p className="max-w-xl text-lg leading-8 text-muted-foreground">
                {tr(
                  "Moko collecte ou importe les données de votre étude, repère les erreurs de saisie, applique les contrôles et calculs propres à votre domaine, puis génère le rapport et le script reproductible. Avec un compte, travaillez en équipe, collectez sur le terrain et publiez vos rapports.",
                  "Moko collects or imports your study data, spots data-entry errors, applies the checks and calculations of your field, then produces the report and a reproducible script. With an account, work as a team, collect in the field and publish your reports.",
                )}
              </p>
              <HeroActions />
              <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-emerald-500" />{" "}
                  {tr("Vos données restent à vous", "Your data stays yours")}
                </span>
                <span className="flex items-center gap-1.5">
                  <Globe className="size-4 text-indigo-600 dark:text-indigo-400" aria-hidden /> CSV · Excel · KoboToolbox · ODK · {tr("collecte terrain", "field collection")}
                </span>
              </div>
            </div>
            <Card className="space-y-4 self-start p-6">
              <p className="text-sm font-semibold">{tr("Aperçu du projet démo", "Demo project preview")}</p>
              <div className="grid grid-cols-3 gap-3">
                {[
                  [tr("Enfants", "Children"), "16"],
                  [tr("MAS", "SAM"), "4"],
                  [tr("MAM", "MAM"), "2"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-background p-3">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="text-2xl font-semibold tabular-nums">{value}</p>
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
                    <div className="flex justify-between text-xs">
                      <span className="font-mono">{name}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {pct}% {tr("complétude", "complete")}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-cyan-600 dark:bg-cyan-400" style={{ width: `${pct}%` }} />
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
          <h2 className="text-3xl font-semibold">
            {tr("De la collecte au rapport, guidé pas à pas.", "From collection to report, step by step.")}
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules().map((module) => (
              <Card key={module.key} className="group relative p-5 transition-colors hover:border-cyan-600/50 has-focus-visible:ring-2 has-focus-visible:ring-ring dark:hover:border-cyan-400/50">
                <div className="mb-3 flex items-start justify-between">
                  <module.icon className="size-5 text-cyan-700 dark:text-cyan-400" aria-hidden />
                  <ArrowRight className="size-4 text-muted-foreground motion-safe:transition-transform group-hover:translate-x-0.5" aria-hidden />
                </div>
                <h3 className="font-semibold">
                  {/* Lien étendu à toute la carte. */}
                  <Link href={moduleHref(module.key, signedOut)} prefetch={false} className="after:absolute after:inset-0 focus-visible:outline-none">
                    {module.title}
                  </Link>
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{module.text}</p>
              </Card>
            ))}
          </div>
        </section>

        <section id="workflow" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <Card className="grid gap-6 p-8 lg:grid-cols-4">
            {steps.map(([step, title, text]) => (
              <div key={step}>
                <p className="text-sm font-medium text-cyan-700 dark:text-cyan-400">{tr(`Étape ${step}`, `Step ${step}`)}</p>
                <h3 className="mt-1 font-semibold">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </Card>
        </section>

        {/* Tarifs : masqués tant que l'offre SaaS est en pause (NEXT_PUBLIC_SAAS_ENABLED). */}
        {isSaasEnabled() && (
        <section id="tarifs" aria-labelledby="home-pricing" className="mx-auto max-w-7xl scroll-mt-20 space-y-8 px-4 pb-16 sm:px-6">
          <div>
            <h2 id="home-pricing" className="text-3xl font-semibold">{tr("Nos offres", "Our plans")}</h2>
            <p className="mt-2 max-w-2xl text-muted-foreground">
              {tr("Commencez gratuitement, puis choisissez selon la taille de votre étude et de votre équipe.", "Start for free, then choose by the size of your study and your team.")}
            </p>
          </div>
          <PricingPlans heading="h3" />
        </section>
        )}

        <HomeShowcase />
      </main>
      <MarketingFooter />
    </div>
  );
}
