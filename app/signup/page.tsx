"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LocalContinue } from "@/components/auth/local-continue";
import { OtpForm } from "@/components/auth/otp-form";
import { Card } from "@/components/ui/card";
import { isCloudAuthEnabled } from "@/lib/auth/mode";

export default function SignupPage() {
  const cloudAuth = isCloudAuthEnabled();

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-lg p-6">
        <Logo />
        <h1 className="mt-6 text-2xl font-black">
          {cloudAuth ? "Créer un espace chercheur" : "Essayer DataClira sans compte"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {cloudAuth
            ? "Plan Gratuit : 3 projets, 25 000 lignes, scripts R. Un code à 6 chiffres arrive par email — pas de mot de passe."
            : "Importez, nettoyez, explorez et exportez dès maintenant. Tout est stocké localement sur cet appareil."}
        </p>
        <div className="mt-6">
          {cloudAuth ? (
            <OtpForm mode="signup" submitLabel="Envoyer le code d’essai" />
          ) : (
            <LocalContinue
              title="Démarrer en local"
              description="Pas d’email, pas d’OTP. Vos jeux de données et règles restent dans le navigateur jusqu’à ce que le cloud soit réactivé."
            />
          )}
        </div>
        {cloudAuth ? (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Déjà inscrit ?{" "}
            <Link href="/login" className="text-cyan-500">
              Connexion
            </Link>
          </p>
        ) : (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Déjà un projet démo ?{" "}
            <Link href="/app" className="text-cyan-500">
              Ouvrir le studio
            </Link>
          </p>
        )}
      </Card>
    </div>
  );
}
