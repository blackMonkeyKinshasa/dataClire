"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SessionSync } from "@/components/auth/session-sync";
import { isLocalOnlyMode } from "@/lib/auth/mode";
import { useAppStore } from "@/lib/store/app-store";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void useAppStore.persist.rehydrate().finally(() => {
      const state = useAppStore.getState();
      for (const project of state.projects) state.recompute(project.id);
      if (isLocalOnlyMode() && !state.user) {
        state.signIn({
          email: "local@dataclera.demo",
          fullName: "Chercheur local",
          institution: "Mode démonstration",
        });
      }
      setReady(true);
    });
  }, []);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Chargement de DataClira…
      </div>
    );
  }

  return (
    <>
      <SessionSync />
      {children}
    </>
  );
}
