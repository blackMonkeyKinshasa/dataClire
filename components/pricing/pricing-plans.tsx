"use client";

import { useId } from "react";
import Link from "next/link";
import { ArrowRight, Check, HandCoins, Info, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/section-header";
import { isTrial } from "@/lib/auth/account";
import { useSiteUser } from "@/lib/auth/session";
import { tr } from "@/lib/i18n";
import { customPayments, formatUsd, offers, type Offer } from "@/lib/saas/offers";
import { cn } from "@/lib/utils";

/** Les trois offres, puis le paiement personnalisé. `heading` : niveau de titre des cartes. */
export function PricingPlans({ heading: Heading = "h2" }: { heading?: "h2" | "h3" }) {
  const signedOut = isTrial(useSiteUser());
  const list = offers();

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

      <div className="grid gap-5 lg:grid-cols-3">
        {list.map((offer) => (
          <OfferCard key={offer.id} offer={offer} heading={Heading} signedOut={signedOut} />
        ))}
      </div>

      <Card className="flex flex-wrap items-start gap-x-4 gap-y-5 p-6" data-testid="offer-custom">
        <IconTile icon={HandCoins} />
        <div className="min-w-0 flex-1 basis-64">
          <Heading className="text-lg font-semibold">{tr("Paiement personnalisé", "Custom payment")}</Heading>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {tr("Aucune de ces offres ne correspond à votre budget ? Dites-nous ce qu'il vous faut, nous fixons le prix et le rythme ensemble.", "None of these plans fits your budget? Tell us what you need and we agree on the price and schedule together.")}
          </p>
          <ul className="mt-4 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
            {customPayments().map((item) => (
              <li key={item} className="flex gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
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

function OfferCard({ offer, heading: Heading, signedOut }: { offer: Offer; heading: "h2" | "h3"; signedOut: boolean }) {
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

      <div className="mt-5 min-h-18">
        <p className="flex items-baseline gap-1.5">
          <span className="text-4xl font-semibold tracking-tight tabular-nums">{formatUsd(offer.price)}</span>
          {offer.per ? <span className="text-sm text-muted-foreground">{offer.per}</span> : null}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {offer.note}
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
