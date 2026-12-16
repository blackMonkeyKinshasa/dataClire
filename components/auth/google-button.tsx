"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured, supabasePublicEnv } from "@/lib/supabase/env";
import { getLocale, tr } from "@/lib/i18n";
import { GOOGLE_GSI_SCRIPT, createNonce, googleClientId } from "@/lib/auth/google";
import { needsOnboarding, onboardingUrl } from "@/lib/auth/onboarding";
import { applyAuthUser } from "@/lib/auth/session";

/** Sous-ensemble de l'API Google Identity Services utilisé ici. */
type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: { credential: string }) => void;
        nonce: string;
        context: "signin";
        ux_mode: "popup";
        itp_support: boolean;
        use_fedcm_for_prompt: boolean;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: { type: "standard"; theme: "outline"; size: "large"; shape: "pill"; text: "continue_with"; logo_alignment: "left"; width: number; locale: string },
      ) => void;
    };
  };
};
declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const CLIENT_ID = googleClientId();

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

/** Repli sans ID client Google : redirection OAuth de Supabase, puis /auth/callback. */
function OAuthGoogleButton() {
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
      <Separator />
    </>
  );
}

function Separator() {
  return (
    <p className="my-4 flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      {tr("ou par email", "or by email")}
    </p>
  );
}

/**
 * Bouton officiel Google (doc Supabase, « Google pre-built ») : script `gsi/client`,
 * nonce haché pour Google, brut pour `signInWithIdToken`, FedCM activé.
 * Après la connexion, même contrôle de fiche que pour le code e-mail.
 */
function GoogleIdentityButton({ clientId }: { clientId: string }) {
  const router = useRouter();
  const container = useRef<HTMLDivElement>(null);

  async function initialise() {
    const google = window.google;
    const parent = container.current;
    if (!google || !parent) return;
    const nonce = await createNonce();
    google.accounts.id.initialize({
      client_id: clientId,
      nonce: nonce.hashed,
      context: "signin",
      ux_mode: "popup",
      itp_support: true,
      use_fedcm_for_prompt: true,
      callback: (response) => {
        void (async () => {
          const supabase = createClient();
          const { data, error } = await supabase.auth.signInWithIdToken({
            provider: "google",
            token: response.credential,
            nonce: nonce.raw,
          });
          if (error || !data.user) {
            toast.error(tr("La connexion Google n’a pas abouti. Réessayez ou utilisez le code par email.", "Google sign-in did not complete. Try again or use the email code."));
            return;
          }
          await applyAuthUser(data.user);
          const target = (await needsOnboarding(supabase, data.user.id)) ? onboardingUrl("/app") : "/app";
          router.push(target);
          router.refresh();
        })();
      },
    });
    google.accounts.id.renderButton(parent, {
      type: "standard",
      theme: "outline",
      size: "large",
      shape: "pill",
      text: "continue_with",
      logo_alignment: "left",
      // Google accepte 200 à 400 px : on suit la largeur du formulaire.
      width: Math.max(200, Math.min(400, Math.round(parent.getBoundingClientRect().width))),
      locale: getLocale(),
    });
  }

  return (
    <>
      <Script src={GOOGLE_GSI_SCRIPT} strategy="afterInteractive" onReady={() => void initialise()} />
      <div ref={container} className="flex min-h-11 w-full justify-center" data-testid="google-signin" />
      <Separator />
    </>
  );
}

/**
 * Connexion Google pour les chercheurs et membres d'organisation.
 * Avec `NEXT_PUBLIC_GOOGLE_CLIENT_ID` : bouton officiel Google. Sinon : redirection OAuth
 * de Supabase, proposée dès que le fournisseur Google y est activé.
 * Les agents de terrain n'ont pas de compte : ils utilisent leur code d'accès (/collect).
 */
export function GoogleButton() {
  if (!isSupabaseConfigured()) return null;
  return CLIENT_ID ? <GoogleIdentityButton clientId={CLIENT_ID} /> : <OAuthGoogleButton />;
}
