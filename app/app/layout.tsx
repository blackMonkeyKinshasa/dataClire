"use client";

import type { ReactNode } from "react";
import { OnboardingGuard } from "@/components/auth/onboarding-guard";
import { AppShell } from "@/components/layout/app-shell";

export default function StudioLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <OnboardingGuard />
      {children}
    </AppShell>
  );
}
