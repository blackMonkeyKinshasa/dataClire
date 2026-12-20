import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Réglages du site public (pied de page : contact, réseaux, liens), une seule ligne
 * dans `site_settings`, lisible sans compte et modifiée par un superadmin (ADR 0016).
 */
export const SOCIALS = ["website", "linkedin", "facebook", "x", "youtube", "instagram", "github", "whatsapp"] as const;
export type Social = (typeof SOCIALS)[number];

export type FooterLink = { label: string; url: string };

export type SiteSettings = {
  tagline: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  extra_links: FooterLink[];
  show_partners: boolean;
  show_publications: boolean;
  updated_at: string | null;
} & Record<`${Social}_url`, string | null>;

export const EMPTY_SITE: SiteSettings = {
  tagline: null,
  contact_email: null,
  contact_phone: null,
  address: null,
  extra_links: [],
  show_partners: true,
  show_publications: true,
  updated_at: null,
  website_url: null,
  linkedin_url: null,
  facebook_url: null,
  x_url: null,
  youtube_url: null,
  instagram_url: null,
  github_url: null,
  whatsapp_url: null,
};

export async function fetchSiteSettings(): Promise<SiteSettings> {
  if (!isSupabaseConfigured()) return EMPTY_SITE;
  const { data, error } = await createClient().from("site_settings").select("*").maybeSingle();
  if (error || !data) return EMPTY_SITE;
  return { ...EMPTY_SITE, ...(data as Partial<SiteSettings>), extra_links: Array.isArray(data.extra_links) ? data.extra_links : [] };
}

export async function saveSiteSettings(settings: SiteSettings) {
  const { error } = await createClient().rpc("platform_update_site_settings", { p: settings });
  if (error) throw error;
}

/** Adresse sûre pour un lien du pied de page : https:// ou chemin du site, rien d'autre. */
export function safeFooterHref(url: string): string | null {
  const value = url.trim();
  if (/^\/[a-z0-9/_-]*$/i.test(value)) return value;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/** Lien `tel:` à partir du numéro affiché (chiffres et + seulement). */
export function telHref(phone: string) {
  return `tel:${phone.replace(/[^+0-9]/g, "")}`;
}

export type ShowcaseOrg = { id: string; name: string; slug: string; logo_path: string; verified_at: string; publications: number };

/** Organisations d'équipe vérifiées avec logo (vide si le réglage les masque). */
export async function fetchShowcase(): Promise<ShowcaseOrg[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await createClient().rpc("public_showcase", { p_limit: 24 });
  if (error) return [];
  return (data ?? []) as ShowcaseOrg[];
}
