/**
 * Clé publique Supabase : nouveau format `sb_publishable_…`.
 * L'ancienne clé `anon` (JWT) reste lue en secours pendant la migration
 * (https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys).
 */
function publishableKey() {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function isSupabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && publishableKey());
}

export function supabasePublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = publishableKey();
  if (!url || !key) {
    throw new Error(
      "Variables NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY manquantes.",
    );
  }
  return { url, publishableKey: key };
}
