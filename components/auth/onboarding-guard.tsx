"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { needsOnboarding, onboardingUrl } from "@/lib/auth/onboarding";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Filet de sécurité du studio : un compte connecté dont la fiche n'est pas complète
 * (onglet fermé avant /bienvenue, lien direct…) y est renvoyé. Une seule lecture par
 * chargement de page ; sans session ou en mode local, rien ne se passe.
 */
export function OnboardingGuard() {
  const router = useRouter();

  useEffect(() => {
    if (!isCloudAuthEnabled() || !isSupabaseConfigured()) return;
    let active = true;
    const supabase = createClient();
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!active || !data.user) return;
      if (await needsOnboarding(supabase, data.user.id)) {
        if (active) router.replace(onboardingUrl(window.location.pathname + window.location.search));
      }
    });
    return () => {
      active = false;
    };
    // Une vérification au montage du studio suffit ; pas à chaque navigation.
  }, [router]);

  return null;
}
