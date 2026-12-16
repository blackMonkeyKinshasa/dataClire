"use client";

import type { ReactNode } from "react";
import { AccountRequired } from "@/components/auth/account-required";
import { isTrial } from "@/lib/auth/account";
import { tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";

/** Collecte terrain : réservée aux comptes (questionnaires et fiches rattachés au compte). */
export default function CollectLayout({ children }: { children: ReactNode }) {
  const trial = useAppStore((state) => isTrial(state.user));
  if (!trial) return children;
  return (
    <AccountRequired
      title={tr("Collecte terrain : compte requis", "Field collection: account required")}
      body={tr(
        "Les questionnaires, les enquêteurs et les fiches reçues sont rattachés à votre compte. Créez un compte gratuit ou connectez-vous pour organiser une collecte.",
        "Questionnaires, enumerators and incoming records belong to your account. Create a free account or sign in to run a data collection.",
      )}
    />
  );
}
