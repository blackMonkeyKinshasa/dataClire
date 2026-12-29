"use client";

import { isFollowUpEnabled } from "@/lib/collect/follow-up-mode";
import { use } from "react";
import { SupervisorGate } from "@/components/collect/supervisor-gate";
import { CloudCollectGate } from "@/components/collect/cloud-collect-gate";
import { SurveyWorkspace } from "@/components/collect/survey-workspace";
import { hasCloudAccount } from "@/lib/auth/account";
import { useAppStore } from "@/lib/store/app-store";

export default function CollectSurveyPage({ params, searchParams }: PageProps<"/app/collect/[id]">) {
  const { id } = use(params);
  // « ?vue=donnees » : ouvre directement les fiches reçues (lien du tableau de bord).
  const vue = use(searchParams).vue;
  const initialTab = vue === "donnees" ? "data" : vue === "suivi" && isFollowUpEnabled() ? "follow" : "form";
  const cloud = useAppStore((state) => hasCloudAccount(state.user));
  return (
    <div className="mx-auto max-w-6xl">
      {cloud ? (
        <CloudCollectGate surveyId={id}>{() => <SurveyWorkspace surveyId={id} initialTab={initialTab} />}</CloudCollectGate>
      ) : (
        <SupervisorGate>{() => <SurveyWorkspace surveyId={id} initialTab={initialTab} />}</SupervisorGate>
      )}
    </div>
  );
}
