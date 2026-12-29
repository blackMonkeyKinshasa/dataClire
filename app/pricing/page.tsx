import type { Metadata } from "next";
import { PricingView } from "./pricing-view";

export const metadata: Metadata = {
  title: "Tarifs — Moko",
  description: "Les offres Moko : Gratuit, Étude et Organisation, ou un paiement personnalisé. Aucun paiement demandé pendant la période de lancement.",
};

/**
 * Tarifs : toujours visibles, pour information. L'offre SaaS reste en pause
 * (NEXT_PUBLIC_SAAS_ENABLED) : ni paiement, ni plafond appliqué dans le studio.
 */
export default function PricingPage() {
  return <PricingView />;
}
