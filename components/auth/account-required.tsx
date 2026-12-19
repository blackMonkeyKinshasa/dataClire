"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { tr } from "@/lib/i18n";

/** Encadré « compte requis » : créer un compte gratuit ou se connecter, sans rien perdre. */
export function AccountRequired({ title, body }: { title: string; body: string }) {
  return (
    <Card className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex items-start gap-3">
        <Lock className="mt-0.5 size-5 shrink-0 text-cyan-600 dark:text-cyan-400" aria-hidden />
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{body}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {tr(
              "Les projets déjà sur cet appareil sont conservés après la connexion.",
              "Projects already on this device are kept after you sign in.",
            )}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="accent" tip={tr("Créer un compte gratuit avec votre e-mail", "Create a free account with your email")}>
          <Link href="/login">{tr("Créer un compte gratuit", "Create a free account")}</Link>
        </Button>
        <Button asChild variant="outline" tip={tr("Se connecter à un compte existant", "Sign in to an existing account")}>
          <Link href="/login">{tr("Se connecter", "Sign in")}</Link>
        </Button>
      </div>
    </Card>
  );
}
