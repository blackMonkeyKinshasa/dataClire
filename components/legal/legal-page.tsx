"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { MarketingFooter, MarketingHeader } from "@/components/layout/marketing-header";
import { tr } from "@/lib/i18n";

/** Adresse de contact (assistance, données personnelles) : réglée dans Vercel, jamais dans le dépôt. */
export function contactEmail() {
  return process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
}

export function ContactLink() {
  const email = contactEmail();
  if (!email) {
    return <>{tr("l’adresse d’assistance indiquée sur l’écran de connexion Google", "the support address shown on the Google sign-in screen")}</>;
  }
  return (
    <a className="text-cyan-700 underline underline-offset-2 dark:text-cyan-400" href={`mailto:${email}`}>
      {email}
    </a>
  );
}

export type LegalSection = { title: string; body: ReactNode };

/** Mise en page commune des pages légales (confidentialité, conditions). */
export function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro: ReactNode; sections: LegalSection[] }) {
  return (
    <div className="min-h-screen bg-background">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-black tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {tr("Dernière mise à jour : ", "Last updated: ")}
          {updated}
        </p>
        <div className="mt-6 text-base leading-relaxed">{intro}</div>
        {sections.map((section, index) => (
          <section key={section.title} className="mt-10" aria-labelledby={`legal-${index}`}>
            <h2 id={`legal-${index}`} className="text-xl font-bold">
              {index + 1}. {section.title}
            </h2>
            <div className="mt-3 space-y-3 leading-relaxed text-foreground/90 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
              {section.body}
            </div>
          </section>
        ))}
        <p className="mt-12 text-sm text-muted-foreground">
          <Link className="underline underline-offset-2" href="/confidentialite">
            {tr("Règles de confidentialité", "Privacy policy")}
          </Link>
          {" · "}
          <Link className="underline underline-offset-2" href="/conditions">
            {tr("Conditions d’utilisation", "Terms of service")}
          </Link>
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
