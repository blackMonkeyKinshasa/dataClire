import { notFound } from "next/navigation";
import { isSaasEnabled } from "@/lib/saas/mode";
import { BillingView } from "./billing-view";

/** Abonnement : masqué tant que l'offre SaaS est en pause (NEXT_PUBLIC_SAAS_ENABLED). */
export default function BillingPage() {
  if (!isSaasEnabled()) notFound();
  return <BillingView />;
}
