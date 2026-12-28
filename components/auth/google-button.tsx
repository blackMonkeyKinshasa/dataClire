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
import { needsOnboarding, onboardingUrl, safeNext } from "@/lib/auth/onboarding";
import { applyAuthUser } from "@/lib/auth/session";
import { recordTerms, TERMS_VERSION } from "@/lib/auth/terms";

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
        options: { type: "standard"; theme: "outline" | "filled_black"; size: "large"; shape: "pill"; text: "continue_with"; logo_alignment: "left"; width: number; locale: string },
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

type ConsentProps = {
  /** Conditions acceptées : sans elles, Google ne s'ouvre pas (le compte serait créé). */
  accepted: boolean;
  /** Clic sans la case cochée : montrer ce qui manque. */
  onBlocked: () => void;
};

/** Page demandée avant la connexion (`/login?next=…`). */
function nextPath() {
  return safeNext(new URLSearchParams(window.location.search).get("next"));
}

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
function OAuthGoogleButton({ accepted, onBlocked }: ConsentProps) {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Retour d'un échec OAuth (/auth/callback → /login?error=oauth).
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "oauth") {
      toast.error(tr("La connexion Google n’a pas abouti. Réessayez ou utilisez le code par email.", "Google sign-in did not complete. Try again or use the email code."));
      params.delete("error");
      const query = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }
  }, []);

  async function start() {
    if (!accepted) return onBlocked();
    setPending(true);
    // Toujours visible ; si Google n'est pas encore activé dans Supabase, on le dit clairement.
    if (!(await googleProviderEnabled())) {
      setPending(false);
      toast.error(tr("La connexion Google n’est pas encore activée sur Moko. Utilisez le code par email.", "Google sign-in is not enabled on Moko yet. Use the email code."));
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?${new URLSearchParams({ next: nextPath(), terms: TERMS_VERSION })}` },
    });
    if (error) {
      setPending(false);
      toast.error(tr("Connexion Google indisponible. Utilisez le code par email.", "Google sign-in unavailable. Use the email code."));
    }
  }

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 w-full" disabled={pending} onClick={() => void start()}>
        {/* « G » officiel de Google, quatre couleurs (charte Sign in with Google). */}
        <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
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
function GoogleIdentityButton({ clientId, accepted, onBlocked }: ConsentProps & { clientId: string }) {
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
          await recordTerms(supabase, data.user);
          await applyAuthUser(data.user);
          const next = nextPath();
          const target = (await needsOnboarding(supabase, data.user.id)) ? onboardingUrl(next) : next;
          router.push(target);
          router.refresh();
        })();
      },
    });
    google.accounts.id.renderButton(parent, {
      type: "standard",
      // Contraste avec la carte : bouton sombre sur thème clair, clair sur thème sombre.
      theme: document.documentElement.classList.contains("dark") ? "outline" : "filled_black",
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
      {/* L'iframe de Google est en thème clair : si son conteneur annonce un autre
          color-scheme, le navigateur lui peint un fond opaque (rectangle blanc autour
          du bouton arrondi). Même color-scheme → fond transparent. */}
      <div className="relative">
        <div ref={container} inert={!accepted} className="flex min-h-11 w-full justify-center [color-scheme:light]" data-testid="google-signin" />
        {/* Le bouton de Google est dans son iframe : tant que la case n'est pas cochée, celui-ci reçoit le clic. */}
        {accepted ? null : (
          <button
            type="button"
            onClick={onBlocked}
            aria-label={tr("Continuer avec Google", "Continue with Google")}
            className="absolute inset-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </div>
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
export function GoogleButton(consent: ConsentProps) {
  if (!isSupabaseConfigured()) return null;
  return CLIENT_ID ? <GoogleIdentityButton clientId={CLIENT_ID} {...consent} /> : <OAuthGoogleButton {...consent} />;
}
