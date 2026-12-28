import { tr } from "@/lib/i18n";
import type { PlanId } from "@/types";

/**
 * Offres présentées au public (/pricing et accueil). Montants en dollars américains.
 * Les volumes reprennent la table `plan_limits` de la base : les changer aux deux endroits.
 * Affichage seulement : aucun paiement ni plafond ne dépend de ce fichier (voir `mode.ts`).
 */
export type Offer = {
  id: PlanId;
  name: string;
  audience: string;
  monthly: number;
  /** Prix pour douze mois payés d'avance. */
  annual: number;
  popular?: boolean;
  /** Introduction de la liste (« Tout Gratuit, plus : »). */
  includes?: string;
  features: string[];
};

export function offers(): Offer[] {
  return [
    {
      id: "free",
      name: tr("Gratuit", "Free"),
      audience: tr("Pour découvrir, un mémoire ou une petite enquête.", "To get started, for a thesis or a small survey."),
      monthly: 0,
      annual: 0,
      features: [
        tr("1 personne, 1 projet dans le cloud", "1 person, 1 cloud project"),
        tr("100 fiches de terrain reçues par mois", "100 field records received per month"),
        tr("100 Mo de stockage", "100 MB of storage"),
        tr("Contrôles, nettoyage et tableaux de bord", "Checks, cleaning and dashboards"),
        tr("Rapport Word, PowerPoint, Excel et PDF", "Word, PowerPoint, Excel and PDF report"),
        tr("Script R", "R script"),
      ],
    },
    {
      id: "pro",
      name: tr("Chercheur Pro", "Researcher Pro"),
      audience: tr("Pour les chercheurs et consultants indépendants.", "For independent researchers and consultants."),
      monthly: 29,
      annual: 290,
      popular: true,
      includes: tr("Tout Gratuit, plus :", "Everything in Free, plus:"),
      features: [
        tr("Jusqu'à 5 personnes", "Up to 5 people"),
        tr("10 projets dans le cloud", "10 cloud projects"),
        tr("10 000 fiches de terrain reçues par mois", "10,000 field records received per month"),
        tr("2 Go de stockage : photos, signatures, fichiers", "2 GB of storage: photos, signatures, files"),
        tr("Scripts R, Stata, Python et SPSS", "R, Stata, Python and SPSS scripts"),
      ],
    },
    {
      id: "team",
      name: tr("Équipe", "Team"),
      audience: tr("Pour les laboratoires, ONG et universités.", "For laboratories, NGOs and universities."),
      monthly: 99,
      annual: 990,
      includes: tr("Tout Chercheur Pro, plus :", "Everything in Researcher Pro, plus:"),
      features: [
        tr("Jusqu'à 50 personnes, avec rôles et droits", "Up to 50 people, with roles and permissions"),
        tr("Projets illimités dans le cloud", "Unlimited cloud projects"),
        tr("1 000 000 de fiches de terrain reçues par mois", "1,000,000 field records received per month"),
        tr("200 Go de stockage", "200 GB of storage"),
        tr("Budget, missions et dépenses du terrain", "Budget, field missions and expenses"),
        tr("Badge « organisation vérifiée » sur vos publications", "“Verified organisation” badge on your publications"),
      ],
    },
  ];
}

export type BillingPeriod = "monthly" | "annual";

/** Prix ramené au mois : en annuel, 290 $ font 24,17 $ par mois. */
export function monthlyPrice(offer: Pick<Offer, "monthly" | "annual">, period: BillingPeriod): number {
  return period === "annual" ? offer.annual / 12 : offer.monthly;
}

/** Économie d'un paiement annuel, comptée en mois offerts (0 pour l'offre gratuite). */
export function freeMonths(offer: Pick<Offer, "monthly" | "annual">): number {
  return offer.monthly ? Math.round(12 - offer.annual / offer.monthly) : 0;
}

export function formatUsd(amount: number): string {
  const digits = Number.isInteger(amount) ? 0 : 2;
  const text = amount.toFixed(digits);
  return tr(`${text.replace(".", ",")} $`, `$${text}`);
}
