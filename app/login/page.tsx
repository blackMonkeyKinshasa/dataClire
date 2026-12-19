"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LocalContinue } from "@/components/auth/local-continue";
import { OtpForm } from "@/components/auth/otp-form";
import { GoogleButton } from "@/components/auth/google-button";
import { LegalLinks } from "@/components/legal/legal-links";
import { BackBar } from "@/components/layout/back-bar";
import { ResearchIllustration } from "@/components/brand/illustrations";
import { Card } from "@/components/ui/card";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { tr } from "@/lib/i18n";

export default function LoginPage() {
  const cloudAuth = isCloudAuthEnabled();

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="theme-invert hidden flex-col justify-between bg-background p-10 text-foreground lg:flex">
        <Logo />
        <ResearchIllustration className="mx-auto w-full max-w-lg" />
        <div>
          <h1 className="text-3xl font-semibold">{tr("Du terrain à l’analyse, au même endroit.", "From the field to the analysis, in one place.")}</h1>
          <p className="mt-3 max-w-md text-muted-foreground">
            {cloudAuth
              ? tr("Nouveau ou déjà inscrit : même porte d’entrée. Un code à 6 chiffres par email, aucun mot de passe à retenir.", "New or returning: same way in. A 6-digit code by email, no password to remember.")
              : tr("Mode démonstration : sauvegarde locale dans le navigateur, sans compte.", "Demo mode: saved locally in the browser, no account.")}
          </p>
        </div>
      </div>
      <div className="flex flex-col p-4 sm:p-6">
        <BackBar logo={false} />
        <div className="flex flex-1 items-center justify-center py-6">
        <Card className="w-full max-w-md p-6">
          <ResearchIllustration className="mx-auto mb-4 h-28 w-auto lg:hidden" />
          <div className="mb-6">
            <h2 className="text-xl font-semibold">{cloudAuth ? tr("Connexion ou inscription", "Sign in or sign up") : tr("Accès local", "Local access")}</h2>
            {cloudAuth ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {tr("Pas encore de compte ? Il est créé à la validation du code, gratuitement.", "No account yet? It is created, for free, when you confirm the code.")}
              </p>
            ) : null}
          </div>
          {cloudAuth ? (
            <>
              <GoogleButton />
              <OtpForm submitLabel={tr("Recevoir un code", "Get a code")} />
              <p className="mt-4 text-center text-xs text-muted-foreground">
                {tr("Agent de terrain ?", "Field agent?")}{" "}
                <Link href="/collect" className="text-cyan-600 dark:text-cyan-400">
                  {tr("Entrez votre code d’accès", "Enter your access code")}
                </Link>
              </p>
            </>
          ) : (
            <>
              <LocalContinue />
              <p className="mt-4 text-center text-xs text-muted-foreground">
                {tr("L'authentification cloud (email + OTP) est en pause pour cette phase produit.", "Cloud sign-in (email + OTP) is paused for this product phase.")}
              </p>
            </>
          )}
          <LegalLinks />
        </Card>
        </div>
      </div>
    </div>
  );
}
