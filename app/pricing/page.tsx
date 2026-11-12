"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/layout/marketing-header";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { PLAN_LIMITS } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";

export default function PricingPage() {
  const changePlan = useAppStore((state) => state.changePlan);
  const user = useAppStore((state) => state.user);

  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <main className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-500">Tarifs modulaires</p>
        <h1 className="mt-2 text-4xl font-black">Un plan pour chaque laboratoire.</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Stripe Billing gère les abonnements réels en production. Ici, le changement de plan est
          simulé localement pour explorer les plafonds (lignes, projets, langages).
        </p>
        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          {(Object.keys(PLAN_LIMITS) as Array<keyof typeof PLAN_LIMITS>).map((id) => {
            const plan = PLAN_LIMITS[id];
            const featured = id === "pro";
            return (
              <Card key={id} className={`p-6 ${featured ? "ring-2 ring-cyan-500" : ""}`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-black">{plan.label}</h2>
                  {featured && <Badge>Recommandé</Badge>}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
                <p className="mt-6 text-4xl font-black">
                  {plan.priceMonthly === 0 ? "0 €" : `${plan.priceMonthly} €`}
                  <span className="text-sm font-medium text-muted-foreground"> / mois</span>
                </p>
                {plan.priceAnnual > 0 && (
                  <p className="text-xs text-muted-foreground">{plan.priceAnnual} € / an</p>
                )}
                <ul className="mt-6 space-y-2 text-sm">
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-4 text-cyan-500" />
                    {plan.projects} projet{plan.projects > 1 ? "s" : ""} actif{plan.projects > 1 ? "s" : ""}
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-4 text-cyan-500" />
                    {plan.rows.toLocaleString("fr-FR")} lignes / dataset
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-4 text-cyan-500" />
                    Scripts : {plan.languages.join(", ").toUpperCase()}
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-4 text-cyan-500" />
                    {plan.cloudStorage ? "Stockage cloud sécurisé" : "Stockage local du navigateur"}
                  </li>
                </ul>
                <Button
                  className="mt-6 w-full"
                  variant={featured ? "accent" : "outline"}
                  onClick={() => {
                    if (!user) return;
                    changePlan(id);
                  }}
                  asChild={!user}
                >
                  {user ? (
                    <span>Choisir {plan.label}</span>
                  ) : (
                    <Link href="/signup">Commencer</Link>
                  )}
                </Button>
              </Card>
            );
          })}
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
