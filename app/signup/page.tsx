"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { OtpForm } from "@/components/auth/otp-form";
import { Card } from "@/components/ui/card";

export default function SignupPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-lg p-6">
        <Logo />
        <h1 className="mt-6 text-2xl font-black">Créer un espace chercheur</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Plan Gratuit : 1 projet, 5 000 lignes, scripts R. Un code à 6 chiffres arrive par
          email — pas de mot de passe.
        </p>
        <div className="mt-6">
          <OtpForm mode="signup" submitLabel="Envoyer le code d’essai" />
        </div>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Déjà inscrit ?{" "}
          <Link href="/login" className="text-cyan-500">
            Connexion
          </Link>
        </p>
      </Card>
    </div>
  );
}
