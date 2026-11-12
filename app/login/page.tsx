"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { OtpForm } from "@/components/auth/otp-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card } from "@/components/ui/card";

export default function LoginPage() {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-950 p-10 text-slate-100 lg:flex">
        <Logo />
        <div>
          <h1 className="text-3xl font-black">Reprenez votre pipeline de recherche.</h1>
          <p className="mt-3 max-w-md text-slate-400">
            Connexion par email et code à 6 chiffres. Aucun mot de passe à retenir.
          </p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <Card className="w-full max-w-md p-6">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="text-xl font-black">Connexion</h2>
            <ThemeToggle />
          </div>
          <OtpForm mode="login" submitLabel="Recevoir un code" />
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Pas de compte ?{" "}
            <Link href="/signup" className="text-cyan-500">
              Créer un essai
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
