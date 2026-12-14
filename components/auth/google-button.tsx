"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/** Google est proposé si le fournisseur est configuré côté Supabase (voir supabase/config.toml). */
export function isGoogleAuthEnabled() {
  return process.env.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED === "true";
}

/**
 * Connexion Google pour les chercheurs et membres d'organisation.
 * Les agents de terrain n'ont pas de compte : ils utilisent leur code d'accès (/collect).
 */
export function GoogleButton() {
  const [pending, setPending] = useState(false);
  if (!isGoogleAuthEnabled()) return null;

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
