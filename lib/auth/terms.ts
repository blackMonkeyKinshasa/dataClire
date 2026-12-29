import type { SupabaseClient, User } from "@supabase/supabase-js";

/** Date de la version des conditions acceptée : à changer avec le texte de /conditions. */
export const TERMS_VERSION = "2026-12-29";

/** Trace d'acceptation, rangée dans les métadonnées du compte. */
export function termsMetadata(now = new Date()) {
  return { terms_version: TERMS_VERSION, terms_accepted_at: now.toISOString() };
}

export function hasAcceptedTerms(user: Pick<User, "user_metadata"> | null | undefined) {
  return user?.user_metadata?.terms_version === TERMS_VERSION;
}

/**
 * Garde la trace de la case cochée avant la connexion (compte créé avec Google, ou compte
 * d'avant cette version). Un échec réseau ne bloque pas la connexion : la prochaine réessaie.
 */
export async function recordTerms(supabase: { auth: Pick<SupabaseClient["auth"], "updateUser"> }, user: User) {
  if (hasAcceptedTerms(user)) return;
  await supabase.auth.updateUser({ data: termsMetadata() }).catch(() => null);
}
