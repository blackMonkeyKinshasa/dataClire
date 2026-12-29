"use client";

import { MarketingFooter, MarketingHeader } from "@/components/layout/marketing-header";
import { PricingPlans } from "@/components/pricing/pricing-plans";
import { tr } from "@/lib/i18n";

function questions() {
  return [
    [
      tr("Dois-je payer maintenant ?", "Do I have to pay now?"),
      tr("Non. Aucun paiement n'est demandé pendant la période de lancement et aucune carte n'est à donner.", "No. No payment is requested during the launch period and no card is needed."),
    ],
    [
      tr("Et si mon étude dure plus de 6 mois ?", "What if my study lasts more than 6 months?"),
      tr("Demandez un paiement personnalisé : nous fixons ensemble la durée et le prix. Le paiement en plusieurs fois et la facture sont possibles.", "Ask for a custom payment: we agree on the duration and the price together. Instalments and invoices are possible."),
    ],
    [
      tr("Qu'est-ce qu'une « fiche de terrain » ?", "What is a “field record”?"),
      tr("Un questionnaire rempli sur le téléphone d'un enquêteur et reçu dans votre espace. Les lignes d'un fichier CSV ou Excel importé ne sont pas comptées.", "One questionnaire filled in on an enumerator's phone and received in your space. Rows of an imported CSV or Excel file are not counted."),
    ],
    [
      tr("Puis-je essayer sans créer de compte ?", "Can I try without an account?"),
      tr("Oui. Le studio s'ouvre directement et tout reste dans votre navigateur. Un compte sert à garder vos projets dans le cloud, à collecter et à travailler à plusieurs.", "Yes. The studio opens right away and everything stays in your browser. An account lets you keep projects in the cloud, collect data and work together."),
    ],
    [
      tr("Mes données restent-elles à moi ?", "Does my data stay mine?"),
      tr("Oui, quelle que soit l'offre. Vous pouvez les exporter ou les effacer à tout moment.", "Yes, on every plan. You can export or erase it at any time."),
    ],
  ];
}

export function PricingView() {
  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <main className="mx-auto max-w-7xl space-y-14 px-4 py-14 sm:px-6">
        <div className="space-y-8">
          <div>
            <h1 className="text-4xl font-semibold">{tr("Des prix simples, du mémoire à la grande enquête.", "Simple pricing, from a thesis to a large survey.")}</h1>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              {tr("Commencez gratuitement. Passez à une offre supérieure quand votre étude ou votre équipe grandit.", "Start for free. Move up when your study or your team grows.")}
            </p>
          </div>
          <PricingPlans />
        </div>
        <section aria-labelledby="pricing-questions">
          <h2 id="pricing-questions" className="text-2xl font-semibold">{tr("Questions sur les prix", "Pricing questions")}</h2>
          <dl className="mt-5 grid gap-x-10 gap-y-6 md:grid-cols-2">
            {questions().map(([question, answer]) => (
              <div key={question} className="border-t border-border pt-4">
                <dt className="font-semibold">{question}</dt>
                <dd className="mt-1.5 text-sm leading-6 text-muted-foreground">{answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
