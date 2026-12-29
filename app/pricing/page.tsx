import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isSaasEnabled } from "@/lib/saas/mode";
import { PricingView } from "./pricing-view";

export const metadata: Metadata = {
  title: "Tarifs — Moko",
  description: "Les offres Moko : Gratuit, Étude et Organisation, ou un paiement personnalisé. Aucun paiement demandé pendant la période de lancement.",
};

/**
 * Tarifs : retirés du site tant que l'offre SaaS est en pause (NEXT_PUBLIC_SAAS_ENABLED) :
 * la page renvoie à l'accueil. Le code des offres est conservé.
 */
export default function PricingPage() {
  if (!isSaasEnabled()) redirect("/");
  return <PricingView />;
}
