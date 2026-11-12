"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SessionSync } from "@/components/auth/session-sync";
import { useAppStore } from "@/lib/store/app-store";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void useAppStore.persist.rehydrate().finally(() => {
      const { projects, recompute } = useAppStore.getState();
      for (const project of projects) recompute(project.id);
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
