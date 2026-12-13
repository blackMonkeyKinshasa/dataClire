"use client";

import { use } from "react";
import { SupervisorGate } from "@/components/collect/supervisor-gate";
import { SurveyWorkspace } from "@/components/collect/survey-workspace";

export default function CollectSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <div className="mx-auto max-w-6xl">
      <SupervisorGate>{() => <SurveyWorkspace surveyId={id} />}</SupervisorGate>
    </div>
  );
}
