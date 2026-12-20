"use client";

import { useEffect, useState, type ComponentType } from "react";
import Link from "next/link";
import { Facebook, Github, Globe, Instagram, Linkedin, Mail, MapPin, MessageCircle, Phone, Twitter, Youtube } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { tr } from "@/lib/i18n";
import { isSaasEnabled } from "@/lib/saas/mode";
import { EMPTY_SITE, fetchSiteSettings, safeFooterHref, SOCIALS, telHref, type SiteSettings, type Social } from "@/lib/site/settings";

const SOCIAL_META: Record<Social, { label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }> = {
  website: { label: "Site web", icon: Globe },
  linkedin: { label: "LinkedIn", icon: Linkedin },
  facebook: { label: "Facebook", icon: Facebook },
  x: { label: "X", icon: Twitter },
  youtube: { label: "YouTube", icon: Youtube },
  instagram: { label: "Instagram", icon: Instagram },
  github: { label: "GitHub", icon: Github },
  whatsapp: { label: "WhatsApp", icon: MessageCircle },
};

let cache: Promise<SiteSettings> | null = null;

/** Réglages du site, lus une fois par chargement de page (partagés par l'accueil et le pied de page). */
export function useSiteSettings(): SiteSettings | null {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  useEffect(() => {
    let live = true;
    cache ??= fetchSiteSettings();
    void cache.then((value) => live && setSettings(value));
    return () => {
      live = false;
    };
  }, []);
  return settings;
}

/** Pied de page des pages publiques : contenu réglé dans la console /admin (« Site public »). */
export function SiteFooter() {
  const settings = useSiteSettings();
  return <SiteFooterPreview settings={settings ?? EMPTY_SITE} />;
}

function FooterLinkItem({ href, children }: { href: string; children: React.ReactNode }) {
  const external = /^https:/.test(href);
  return (
    <li>
      {external ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center hover:text-foreground hover:underline">
          {children}
        </a>
      ) : (
        <Link href={href} className="inline-flex min-h-8 items-center hover:text-foreground hover:underline">
          {children}
        </Link>
      )}
    </li>
  );
}

export function SiteFooterPreview({ settings }: { settings: SiteSettings }) {
  const socials = SOCIALS.map((key) => ({ key, url: settings[`${key}_url`] ? safeFooterHref(settings[`${key}_url`]!) : null })).filter((item) => item.url);
  const extra = settings.extra_links.map((link) => ({ label: link.label.trim(), href: safeFooterHref(link.url) })).filter((link) => link.label && link.href);
  const hasContact = settings.contact_email || settings.contact_phone || settings.address;

  return (
    <footer className="border-t border-border bg-card/40 text-sm text-muted-foreground">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs">{settings.tagline || tr("Données de recherche propres, sans écrire de code.", "Clean research data, without writing code.")}</p>
          {socials.length ? (
            <ul className="flex flex-wrap gap-1" aria-label={tr("Réseaux sociaux", "Social networks")}>
              {socials.map(({ key, url }) => {
                const { label, icon: Icon } = SOCIAL_META[key];
                return (
                  <li key={key}>
                    <a
                      href={url!}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={tr(`${label} (nouvel onglet)`, `${label} (new tab)`)}
                      title={label}
                      className="inline-flex size-11 items-center justify-center rounded-lg border border-border hover:bg-muted hover:text-foreground"
                    >
                      <Icon className="size-4" aria-hidden />
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <nav aria-label={tr("Produit", "Product")}>
          <h2 className="mb-2 font-semibold text-foreground">{tr("Produit", "Product")}</h2>
          <ul>
            <FooterLinkItem href="/app">{tr("Ouvrir le studio", "Open the studio")}</FooterLinkItem>
            <FooterLinkItem href="/publications">Publications</FooterLinkItem>
            <FooterLinkItem href="/app/faq">{tr("Questions fréquentes", "FAQ")}</FooterLinkItem>
            {isSaasEnabled() ? <FooterLinkItem href="/pricing">{tr("Tarifs", "Pricing")}</FooterLinkItem> : null}
            <FooterLinkItem href="/login">{tr("Se connecter", "Sign in")}</FooterLinkItem>
          </ul>
        </nav>

        <nav aria-label={tr("Informations", "Information")}>
          <h2 className="mb-2 font-semibold text-foreground">{tr("Informations", "Information")}</h2>
          <ul>
            <FooterLinkItem href="/confidentialite">{tr("Confidentialité", "Privacy")}</FooterLinkItem>
            <FooterLinkItem href="/conditions">{tr("Conditions d'utilisation", "Terms of use")}</FooterLinkItem>
            {extra.map((link) => (
              <FooterLinkItem key={`${link.label}-${link.href}`} href={link.href!}>
                {link.label}
              </FooterLinkItem>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="mb-2 font-semibold text-foreground">{tr("Nous contacter", "Contact us")}</h2>
          {hasContact ? (
            <address className="space-y-2 not-italic">
              {settings.contact_email ? (
                <a href={`mailto:${settings.contact_email}`} className="flex min-h-8 items-center gap-2 break-all hover:text-foreground hover:underline">
                  <Mail className="size-4 shrink-0" aria-hidden />
                  {settings.contact_email}
                </a>
              ) : null}
              {settings.contact_phone ? (
                <a href={telHref(settings.contact_phone)} className="flex min-h-8 items-center gap-2 hover:text-foreground hover:underline">
                  <Phone className="size-4 shrink-0" aria-hidden />
                  {settings.contact_phone}
                </a>
              ) : null}
              {settings.address ? (
                <p className="flex gap-2 whitespace-pre-line">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {settings.address}
                </p>
              ) : null}
            </address>
          ) : (
            <p>{tr("Les coordonnées seront bientôt publiées.", "Contact details coming soon.")}</p>
          )}
        </div>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-7xl px-4 py-4 text-xs sm:px-6">
          © {new Date().getFullYear()} DataClira · {tr("science ouverte, données maîtrisées.", "open science, data under your control.")}
        </p>
      </div>
    </footer>
  );
}
