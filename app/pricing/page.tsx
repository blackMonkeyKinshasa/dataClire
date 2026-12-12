import { notFound } from "next/navigation";
import { isSaasEnabled } from "@/lib/saas/mode";
import { PricingView } from "./pricing-view";

/** Tarifs : masqués tant que l'offre SaaS est en pause (NEXT_PUBLIC_SAAS_ENABLED). */
export default function PricingPage() {
  if (!isSaasEnabled()) notFound();
  return <PricingView />;
}
