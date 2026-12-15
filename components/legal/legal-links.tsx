"use client";

import Link from "next/link";
import { tr } from "@/lib/i18n";

/** Liens légaux sous les formulaires de connexion et d'inscription. */
export function LegalLinks() {
  return (
    <p className="mt-4 text-center text-xs text-muted-foreground">
      <Link className="underline-offset-2 hover:underline" href="/confidentialite">
        {tr("Confidentialité", "Privacy")}
      </Link>
      {" · "}
      <Link className="underline-offset-2 hover:underline" href="/conditions">
        {tr("Conditions d’utilisation", "Terms of service")}
      </Link>
    </p>
  );
}
