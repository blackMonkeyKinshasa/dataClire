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
  price: number;
  /** Ce que couvre le prix (« / étude »). */
  per?: string;
  /** Précision affichée sous le montant. */
  note: string;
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
      audience: tr("Pour les étudiants et pour découvrir Moko.", "For students and to discover Moko."),
      price: 0,
      note: tr("Sans carte bancaire", "No card needed"),
      features: [
        tr("1 personne, 1 projet dans le cloud", "1 person, 1 cloud project"),
        tr("500 fiches de terrain reçues par mois", "500 field records received per month"),
        tr("500 Mo de stockage", "500 MB of storage"),
        tr("Contrôles, nettoyage et tableaux de bord", "Checks, cleaning and dashboards"),
        tr("Rapport Word, PowerPoint, Excel et PDF", "Word, PowerPoint, Excel and PDF report"),
        tr("Script R", "R script"),
      ],
    },
    {
      id: "pro",
      name: tr("Étude", "Study"),
      audience: tr("Pour une enquête, une thèse financée ou un consultant.", "For one survey, a funded PhD or a consultant."),
      price: 390,
      per: tr("/ étude", "/ study"),
      note: tr("Payé une fois, pour 6 mois", "Paid once, for 6 months"),
      popular: true,
      includes: tr("Tout Gratuit, plus :", "Everything in Free, plus:"),
      features: [
        tr("Jusqu'à 10 personnes", "Up to 10 people"),
        tr("1 projet dans le cloud, ouvert 6 mois", "1 cloud project, open for 6 months"),
        tr("20 000 fiches de terrain au total, sans limite par mois", "20,000 field records in total, no monthly limit"),
        tr("10 Go de stockage : photos, signatures, fichiers", "10 GB of storage: photos, signatures, files"),
        tr("Scripts R, Stata, Python et SPSS", "R, Stata, Python and SPSS scripts"),
      ],
    },
    {
      id: "team",
      name: tr("Organisation", "Organisation"),
      audience: tr("Pour les ONG, laboratoires et universités.", "For NGOs, laboratories and universities."),
      price: 1990,
      per: tr("/ an", "/ year"),
      note: tr("Toutes vos études, une seule facture par an", "All your studies, one invoice a year"),
      includes: tr("Tout Étude, plus :", "Everything in Study, plus:"),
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

/** Cas couverts par le paiement personnalisé, à convenir avec l'équipe. */
export function customPayments(): string[] {
  return [
    tr("Paiement en plusieurs fois ou par trimestre", "Payment in instalments or quarterly"),
    tr("Étude de plus de 6 mois, ou plusieurs études", "A study longer than 6 months, or several studies"),
    tr("Facture pour une ONG, une université ou un bailleur", "Invoice for an NGO, a university or a funder"),
    tr("Recensement ou grande enquête, avec formation et accompagnement", "Census or large survey, with training and support"),
  ];
}

/** « 1 990 $ » en français, « $1,990 » en anglais. Montants entiers. */
export function formatUsd(amount: number): string {
  const group = (separator: string) => String(amount).replace(/\B(?=(\d{3})+$)/g, separator);
  return tr(`${group("\u202f")} $`, `$${group(",")}`);
}
