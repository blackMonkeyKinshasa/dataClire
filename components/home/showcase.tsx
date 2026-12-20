"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { OrgLogo } from "@/components/organisations/logo-field";
import { VerifiedBadge } from "@/components/organisations/verified-badge";
import { useSiteSettings } from "@/components/layout/site-footer";
import { latestPublicPublications, type PublicationSummary } from "@/lib/publications/client";
import { fetchShowcase, type ShowcaseOrg } from "@/lib/site/settings";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { formatNumber } from "@/lib/utils";
import { tr } from "@/lib/i18n";

/**
 * Vitrine de la page d'accueil (ADR 0016) : organisations vérifiées (logo) et dernières
 * publications grand public. Chaque section n'apparaît que si elle a du contenu.
 */
export function HomeShowcase() {
  const settings = useSiteSettings();
  const [orgs, setOrgs] = useState<ShowcaseOrg[]>([]);
  const [publications, setPublications] = useState<PublicationSummary[]>([]);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let live = true;
    void fetchShowcase().then((list) => live && setOrgs(list));
    void latestPublicPublications(3)
      .then((list) => live && setPublications(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const showOrgs = settings?.show_partners !== false && orgs.length > 0;
  const showPublications = settings?.show_publications !== false && publications.length > 0;
  if (!showOrgs && !showPublications) return null;

  return (
    <>
      {showOrgs ? (
        <section aria-labelledby="partners-title" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <h2 id="partners-title" className="text-2xl font-semibold">
            {tr("Ils travaillent avec DataClira", "They work with DataClira")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr("Organisations dont l'identité a été vérifiée par notre équipe.", "Organisations whose identity was verified by our team.")}
          </p>
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {orgs.map((org) => (
              <li key={org.id}>
                <Card className="flex h-full flex-col items-center gap-2 p-4 text-center">
                  <OrgLogo path={org.logo_path} name={org.name} size="lg" />
                  <p className="line-clamp-2 text-sm font-semibold">{org.name}</p>
                  <VerifiedBadge compact />
                  {org.publications > 0 ? <p className="text-xs text-muted-foreground">{tr(`${org.publications} publication(s)`, `${org.publications} publication(s)`)}</p> : null}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {showPublications ? (
        <section aria-labelledby="latest-title" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="latest-title" className="text-2xl font-semibold">
                {tr("Dernières publications", "Latest publications")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {tr("Rapports finaux publiés par les équipes, lisibles sans compte.", "Final reports published by teams, readable without an account.")}
              </p>
            </div>
            <Link href="/publications" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-cyan-700 hover:underline dark:text-cyan-400">
              {tr("Toutes les publications", "All publications")}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="mt-6 grid gap-4 md:grid-cols-3">
            {publications.map((item) => (
              <li key={item.id}>
                {/* Toute la carte est cliquable (lien étendu) ; l'anneau de focus suit la carte. */}
                <Card className="relative flex h-full flex-col gap-2 p-5 focus-within:ring-2 focus-within:ring-ring hover:bg-muted/40">
                  <FileText className="size-5 text-cyan-700 dark:text-cyan-400" aria-hidden />
                  <h3 className="line-clamp-2 font-semibold">
                    <Link href={`/publications/${item.id}`} className="outline-none after:absolute after:inset-0">
                      {item.title}
                    </Link>
                  </h3>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{item.publisher}</span>
                    {item.publisher_verified ? <VerifiedBadge compact /> : null}
                  </p>
                  {item.summary ? <p className="line-clamp-3 text-sm text-muted-foreground">{item.summary}</p> : null}
                  <p className="mt-auto pt-2 text-xs text-muted-foreground">
                    {item.published_at ? new Date(item.published_at).toLocaleDateString(undefined, { dateStyle: "medium" }) : null}
                    {item.completeness != null ? tr(` · complétude ${formatNumber(item.completeness)} %`, ` · ${formatNumber(item.completeness)}% complete`) : null}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
