/**
 * Première connexion : la fiche est-elle complète ? (`profiles.onboarded_at`, migration
 * 20261216100000). Connexion et inscription partagent une page ; c'est ici qu'on
 * distingue un nouveau compte d'un ancien.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const ONBOARDING_PATH = "/bienvenue";

/** Chemin interne seulement (pas de redirection vers un autre site). */
export function safeNext(value: string | null | undefined, fallback = "/app") {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : fallback;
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
