import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Auth cloud (Supabase OTP) — désactivée par défaut.
 * Phase actuelle : démonstration des fonctionnalités + sauvegarde locale (Zustand).
 * Pour réactiver : NEXT_PUBLIC_AUTH_ENABLED=true + clés Supabase.
 */
export function isCloudAuthEnabled() {
  return process.env.NEXT_PUBLIC_AUTH_ENABLED === "true" && isSupabaseConfigured();
}

export function isLocalOnlyMode() {
  return !isCloudAuthEnabled();
}
