/**
 * Première connexion : la fiche est-elle complète ? (`profiles.onboarded_at`, migration
 * 20261216100000). Connexion et inscription partagent une page ; c'est ici qu'on
 * distingue un nouveau compte d'un ancien.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const ONBOARDING_PATH = "/bienvenue";

/** Chemin interne seulement (pas de redirection vers un autre site). */
/**
 * Chemin de retour après connexion : seulement une page de ce site. Le chemin est lu comme
 * le ferait le navigateur (tabulations et retours à la ligne retirés, « \\ » lu « / ») :
 * « /\t/autre-site.example » deviendrait sinon « //autre-site.example » (redirection ouverte).
 */
export function safeNext(value: string | null | undefined, fallback = "/app") {
  if (!value || !value.startsWith("/")) return fallback;
  const base = "https://dataclira.invalid";
  try {
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

export function onboardingUrl(next: string) {
  return `${ONBOARDING_PATH}?next=${encodeURIComponent(safeNext(next))}`;
}


/**
 * Vrai si l'utilisateur doit remplir sa fiche. En cas d'erreur de lecture (réseau,
 * base pas encore migrée), on ne bloque personne : faux.
 */
export async function needsOnboarding(supabase: Pick<SupabaseClient, "from">, userId: string) {
  const { data, error } = await supabase.from("profiles").select("onboarded_at").eq("id", userId).maybeSingle<{ onboarded_at: string | null }>();
  if (error) return false;
  return !data || !data.onboarded_at;
}
