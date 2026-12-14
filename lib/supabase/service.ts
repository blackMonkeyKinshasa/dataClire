import { createClient } from "@supabase/supabase-js";

/**
 * Client à clé secrète (`sb_secret_…`, ancienne clé `service_role` en secours) :
 * serveur uniquement, jamais exposé au navigateur.
 * Réservé aux tâches de plateforme (sondes de santé, purge) — pas aux données de recherche.
 */
export function serviceEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}

export function createServiceClient() {
  const env = serviceEnv();
  if (!env) throw new Error("SUPABASE_SECRET_KEY manquante.");
  return createClient(env.url, env.key, { auth: { persistSession: false, autoRefreshToken: false } });
}
