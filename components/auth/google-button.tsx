"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured, supabasePublicEnv } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

let googleCheck: Promise<boolean> | null = null;

/**
 * Google est proposé dès que le fournisseur est activé dans Supabase
 * (Authentication → Sign In / Providers → Google) : la réponse publique de
 * `/auth/v1/settings` fait foi, sans variable à régler ni redéploiement.
 */
export function googleProviderEnabled(): Promise<boolean> {
  if (!isSupabaseConfigured()) return Promise.resolve(false);
  googleCheck ??= (async () => {
    try {
      const { url, publishableKey } = supabasePublicEnv();
      const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publishableKey } });
      if (!response.ok) return false;
      const settings = (await response.json()) as { external?: { google?: boolean } };
      return settings.external?.google === true;
    } catch {
      return false;
    }
  })();
  return googleCheck;
}

/**
 * Connexion Google pour les chercheurs et membres d'organisation.
 * Les agents de terrain n'ont pas de compte : ils utilisent leur code d'accès (/collect).
 */
export function GoogleButton() {
  const [available, setAvailable] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    void googleProviderEnabled().then((enabled) => {
      if (active) setAvailable(enabled);
    });
    // Retour d'un échec OAuth (/auth/callback → /login?error=oauth).
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "oauth") {
      toast.error(tr("La connexion Google n’a pas abouti. Réessayez ou utilisez le code par email.", "Google sign-in did not complete. Try again or use the email code."));
      params.delete("error");
      const query = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }
    return () => {
      active = false;
    };
  }, []);

  if (!available) return null;

  async function start() {
    setPending(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=/app` },
    });
    if (error) {
      setPending(false);
      toast.error(tr("Connexion Google indisponible. Utilisez le code par email.", "Google sign-in unavailable. Use the email code."));
    }
  }

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 w-full" disabled={pending} onClick={() => void start()}>
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
          <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.7 2.3 2.4 6.6 2.4 11.9S6.7 21.5 12 21.5c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
        </svg>
        {pending ? tr("Redirection…", "Redirecting…") : tr("Continuer avec Google", "Continue with Google")}
      </Button>
      <p className="my-4 flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        {tr("ou par email", "or by email")}
      </p>
    </>
  );
}
