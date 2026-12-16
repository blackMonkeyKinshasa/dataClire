"use client";

import { use } from "react";
import { SupervisorGate } from "@/components/collect/supervisor-gate";
import { CloudCollectGate } from "@/components/collect/cloud-collect-gate";
import { SurveyWorkspace } from "@/components/collect/survey-workspace";
import { hasCloudAccount } from "@/lib/auth/account";
import { useAppStore } from "@/lib/store/app-store";

export default function CollectSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const cloud = useAppStore((state) => hasCloudAccount(state.user));
  return (
    <div className="mx-auto max-w-6xl">
      {cloud ? (
        <CloudCollectGate surveyId={id}>{() => <SurveyWorkspace surveyId={id} />}</CloudCollectGate>
      ) : (
        <SupervisorGate>{() => <SurveyWorkspace surveyId={id} />}</SupervisorGate>
      )}
    </div>
  );
}
