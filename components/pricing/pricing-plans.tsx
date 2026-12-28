"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Check, Info, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/section-header";
import { isTrial } from "@/lib/auth/account";
import { useSiteUser } from "@/lib/auth/session";
import { tr } from "@/lib/i18n";
import { formatUsd, freeMonths, monthlyPrice, offers, type BillingPeriod, type Offer } from "@/lib/saas/offers";
import { cn } from "@/lib/utils";

/** Les trois offres, avec le choix mensuel / annuel. `heading` : niveau de titre des cartes. */
export function PricingPlans({ heading = "h2" }: { heading?: "h2" | "h3" }) {
  const id = useId();
  const [period, setPeriod] = useState<BillingPeriod>("monthly");
  const signedOut = isTrial(useSiteUser());
  const list = offers();
  const gift = Math.max(...list.map(freeMonths));

  return (
    <div className="space-y-6">
      <p className="flex max-w-3xl items-start gap-3 rounded-lg border border-cyan-600/30 bg-cyan-500/10 px-4 py-3 text-sm" data-testid="pricing-notice">
        <Info className="mt-0.5 size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
        <span>
          {tr(
            "Période de lancement : aucun paiement n'est demandé pour l'instant. Ces prix vous donnent une idée des offres à venir ; vous serez prévenu avant tout changement.",
            "Launch period: no payment is requested for now. These prices give you an idea of the coming plans; you will be told before anything changes.",
          )}
        </span>
      </p>

      <fieldset>
        <legend className="sr-only">{tr("Période de paiement", "Billing period")}</legend>
        <div className="flex w-fit gap-1 rounded-lg border border-border bg-muted/50 p-1">
          {(["monthly", "annual"] as const).map((value) => (
            <label
              key={value}
              className="relative flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-transparent px-4 text-sm font-medium text-muted-foreground has-checked:border-border has-checked:bg-card has-checked:font-semibold has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-cyan-500"
            >
              <input type="radio" name={`${id}-period`} value={value} checked={period === value} onChange={() => setPeriod(value)} className="sr-only" />
              {value === "monthly" ? tr("Mensuel", "Monthly") : tr("Annuel", "Yearly")}
              {value === "annual" ? (
                <span className="rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  {tr(`${gift} mois offerts`, `${gift} months free`)}
                </span>
              ) : null}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-5 lg:grid-cols-3">
        {list.map((offer) => (
          <OfferCard key={offer.id} offer={offer} period={period} heading={heading} signedOut={signedOut} />
        ))}
      </div>

      <Card className="flex flex-wrap items-center gap-4 p-5">
        <IconTile icon={Building2} />
        <div className="min-w-0 flex-1 basis-64">
          <p className="font-semibold">{tr("Recensement, ministère, réseau d'ONG ?", "Census, ministry, NGO network?")}</p>
          <p className="text-sm text-muted-foreground">
            {tr("Au-delà de 50 membres ou d'un million de fiches par mois, l'offre se construit avec vous, sur devis.", "Beyond 50 members or one million records per month, we build the plan with you, on quote.")}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/app/assistance?type=question&from=/pricing">
            {tr("Demander un devis", "Request a quote")}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </Card>
    </div>
  );
}

function OfferCard({ offer, period, heading: Heading, signedOut }: { offer: Offer; period: BillingPeriod; heading: "h2" | "h3"; signedOut: boolean }) {
  const id = useId();
  return (
    <article
      aria-labelledby={`${id}-name`}
      data-testid={`offer-${offer.id}`}
      className={cn("flex flex-col rounded-xl border bg-card p-6 lg:row-span-5 lg:grid lg:grid-rows-subgrid lg:gap-y-0", offer.popular ? "border-cyan-600 shadow-md dark:border-cyan-400" : "border-border")}
    >
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2 self-start">
        <Heading id={`${id}-name`} className="text-lg font-semibold">
          {offer.name}
        </Heading>
        {offer.popular ? (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-cyan-700 px-2 py-1 text-xs font-semibold text-white dark:bg-cyan-400 dark:text-slate-950">
            <Star className="size-3.5 fill-current" aria-hidden />
            {tr("Le plus populaire", "Most popular")}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{offer.audience}</p>

      <div className="mt-5 min-h-18" aria-live="polite">
        <p className="flex items-baseline gap-1.5">
          <span className="text-4xl font-semibold tracking-tight tabular-nums">{formatUsd(monthlyPrice(offer, period))}</span>
          <span className="text-sm text-muted-foreground">{tr("/ mois", "/ month")}</span>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {offer.monthly === 0
            ? tr("Sans carte bancaire", "No card needed")
            : period === "annual"
              ? tr(`${formatUsd(offer.annual)} payés une fois par an`, `${formatUsd(offer.annual)} paid once a year`)
              : tr(`ou ${formatUsd(offer.annual)} par an`, `or ${formatUsd(offer.annual)} per year`)}
        </p>
      </div>

      <Button asChild variant={offer.popular ? "accent" : "outline"} className="mt-5 w-full">
        <Link href={signedOut ? "/login" : "/app"} aria-describedby={`${id}-name`}>
          {signedOut ? tr("Commencer gratuitement", "Start for free") : tr("Ouvrir le studio", "Open the studio")}
        </Link>
      </Button>

      <div className="mt-6 border-t border-border pt-5">
        {offer.includes ? <p className="mb-3 text-sm font-semibold">{offer.includes}</p> : null}
        <ul className="space-y-2.5 text-sm">
          {offer.features.map((feature) => (
            <li key={feature} className="flex gap-2.5">
              <Check className="mt-0.5 size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
              {feature}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}
