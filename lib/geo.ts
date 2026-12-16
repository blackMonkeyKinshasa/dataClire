import { COUNTRY_CODES } from "@/lib/countries";

/** Localisation approximative déduite de l'adresse IP par l'hébergeur (aucune coordonnée gardée). */
export type ApproxLocation = { country: string | null; city: string | null };

function decode(value: string | null) {
  if (!value) return null;
  try {
    const text = decodeURIComponent(value).trim();
    return text ? text.slice(0, 100) : null;
  } catch {
    return null;
  }
}

/**
 * Lit les en-têtes géographiques posés par Vercel (`x-vercel-ip-*`), ou Cloudflare
 * (`cf-ipcountry`) en repli. En local, aucun en-tête : tout est nul.
 */
export function locationFromHeaders(headers: Pick<Headers, "get">): ApproxLocation {
  const rawCountry = (headers.get("x-vercel-ip-country") ?? headers.get("cf-ipcountry") ?? "").trim().toUpperCase();
  const country = (COUNTRY_CODES as readonly string[]).includes(rawCountry) ? rawCountry : null;
  return {
    country,
    // La région Vercel n'est qu'un code ISO 3166-2 (« KN ») peu lisible : non reprise, l'utilisateur la saisit.
    city: country ? decode(headers.get("x-vercel-ip-city")) : null,
  };
}
