"use client";

import { useState } from "react";
import { AccountRequired } from "@/components/auth/account-required";
import { ImportForm } from "@/components/onboarding/import-form";
import { isOverTrialLimit, TRIAL_MAX_PROJECTS } from "@/lib/auth/account";
import { tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";

export default function OnboardingPage() {
  // Lu à l'ouverture : le projet qu'on vient de créer ne doit pas afficher « limite atteinte »
  // le temps de passer à sa page (createProject vérifie de toute façon la limite).
  const [overTrialLimit] = useState(() => isOverTrialLimit(useAppStore.getState().user, useAppStore.getState().projects));
  if (overTrialLimit) {
    return (
      <AccountRequired
        title={tr("Essai sans compte : un projet", "No-account trial: one project")}
        body={tr(
          `L'essai sans compte permet ${TRIAL_MAX_PROJECTS} projet (en plus du projet démo). Créez un compte gratuit pour en ajouter d'autres et accéder à la collecte terrain.`,
          `The no-account trial allows ${TRIAL_MAX_PROJECTS} project (besides the demo project). Create a free account to add more and use field collection.`,
        )}
      />
    );
  }
  return <ImportForm />;
}
