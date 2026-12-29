"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { PLAN_LIMITS } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";

export function BillingView() {
  const subscription = useAppStore((state) => state.subscription);
  const invoices = useAppStore((state) => state.invoices);
  const changePlan = useAppStore((state) => state.changePlan);
  const plan = PLAN_LIMITS[subscription.plan];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Abonnement & facturation</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          En production, Stripe Checkout et le Customer Portal gèrent les cartes, Mobile Money via
          Flutterwave/CinetPay, et la rétrogradation automatique en cas d&apos;échec de paiement.
        </p>
      </div>
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Statut</p>
            <h2 className="text-xl font-semibold">{plan.label}</h2>
          </div>
          <Badge tone={subscription.status === "active" ? "emerald" : "amber"}>{subscription.status}</Badge>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Fin de période : {formatDateTime(subscription.currentPeriodEnd)} · {subscription.seats} siège(s)
        </p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        {(Object.keys(PLAN_LIMITS) as Array<keyof typeof PLAN_LIMITS>).map((id) => (
          <Card key={id} className="p-5">
            <h3 className="font-semibold">{PLAN_LIMITS[id].label}</h3>
            <p className="mt-1 text-2xl font-semibold">{PLAN_LIMITS[id].price} ${PLAN_LIMITS[id].months ? ` / ${PLAN_LIMITS[id].months} mois` : ""}</p>
            <Button
              className="mt-4 w-full"
              variant={id === subscription.plan ? "outline" : "default"}
              onClick={() => {
                changePlan(id);
                toast.success(
                  id === "free"
                    ? "Rétrogradation vers le plan Gratuit."
                    : `Checkout simulé : plan ${PLAN_LIMITS[id].label} activé.`,
                );
              }}
            >
              {id === subscription.plan ? "Plan actuel" : "Basculer"}
            </Button>
          </Card>
        ))}
      </div>
      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4 font-semibold">Factures et reçus</div>
        <div className="divide-y divide-border">
          {invoices.map((invoice) => (
            <div key={invoice.id} className="flex items-center justify-between px-5 py-3 text-sm">
              <div>
                <p className="font-medium">{invoice.id}</p>
                <p className="text-xs text-muted-foreground">{formatDateTime(invoice.date)}</p>
              </div>
              <div className="text-right">
                <p className="font-mono">{invoice.amount}</p>
                <Badge tone={invoice.status === "paid" ? "emerald" : "amber"}>{invoice.status}</Badge>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
