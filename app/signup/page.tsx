"use client";

import Link from "next/link";
import { BackBar } from "@/components/layout/back-bar";
import { LocalContinue } from "@/components/auth/local-continue";
import { OtpForm } from "@/components/auth/otp-form";
import { GoogleButton } from "@/components/auth/google-button";
import { LegalLinks } from "@/components/legal/legal-links";
import { Card } from "@/components/ui/card";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { tr } from "@/lib/i18n";

export default function SignupPage() {
  const cloudAuth = isCloudAuthEnabled();

  return (
    <div className="flex min-h-screen flex-col p-4 sm:p-6">
      <BackBar className="mx-auto w-full max-w-5xl" />
      <div className="flex flex-1 items-center justify-center py-6">
      <Card className="w-full max-w-lg p-6">
        <h1 className="text-2xl font-black">
          {cloudAuth ? tr("Créer un espace chercheur", "Create a researcher space") : tr("Essayer DataClira sans compte", "Try DataClira without an account")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {cloudAuth
            ? tr("Plan Gratuit : 3 projets, 25 000 lignes, scripts R. Un code à 6 chiffres arrive par email — pas de mot de passe.", "Free plan: 3 projects, 25,000 rows, R scripts. A 6-digit code arrives by email — no password.")
            : tr("Importez, nettoyez, explorez et exportez dès maintenant. Tout est stocké localement sur cet appareil.", "Import, clean, explore and export right now. Everything is stored locally on this device.")}
        </p>
        <div className="mt-6">
          {cloudAuth ? (
            <>
              <GoogleButton />
              <OtpForm mode="signup" submitLabel={tr("Envoyer le code d’essai", "Send the trial code")} />
            </>
          ) : (
            <LocalContinue
              title={tr("Démarrer en local", "Start locally")}
              description={tr("Pas d’email, pas d’OTP. Vos jeux de données et règles restent dans le navigateur jusqu’à ce que le cloud soit réactivé.", "No email, no OTP. Your datasets and rules stay in the browser until the cloud is switched back on.")}
            />
          )}
        </div>
        {cloudAuth ? (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            {tr("Déjà inscrit ?", "Already signed up?")}{" "}
            <Link href="/login" className="text-cyan-500">
              {tr("Connexion", "Sign in")}
            </Link>
          </p>
        ) : (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            {tr("Déjà un projet démo ?", "Already have a demo project?")}{" "}
            <Link href="/app" className="text-cyan-500">
              {tr("Ouvrir le studio", "Open the studio")}
            </Link>
          </p>
        )}
        <LegalLinks />
      </Card>
      </div>
    </div>
  );
}
