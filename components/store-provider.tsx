"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SessionSync } from "@/components/auth/session-sync";
import { isLocalOnlyMode } from "@/lib/auth/mode";
import { loadWasmKernels } from "@/lib/engine/kernels";
import { restoreWorkbench, useAppStore } from "@/lib/store/app-store";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Statistiques de l'EDA : noyaux Rust/WASM en arrière-plan (repli JS sinon).
    void loadWasmKernels();
    (async () => {
      try {
        await useAppStore.persist.rehydrate();
        // Tables brutes (binaire IndexedDB) ; le nettoyage repart en arrière-plan,
        // l'interface n'attend pas la fin du calcul.
        await restoreWorkbench();
      } catch (error) {
        console.error("DataClira: restauration locale impossible", error);
        if (!cancelled) setFailed(true);
      }
      const state = useAppStore.getState();
      if (isLocalOnlyMode() && !state.user) {
        state.signIn({
          email: "local@dataclera.demo",
          fullName: "Chercheur local",
          institution: "Mode démonstration",
        });
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) {
    return (
      <div
        role="status"
        className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground"
      >
        Chargement de DataClira…
      </div>
    );
  }

  return (
    <>
      {failed && (
        <p
          role="alert"
          className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-center text-xs text-rose-600 dark:text-rose-400"
        >
          Les données locales n&apos;ont pas pu être relues entièrement (stockage du navigateur
          indisponible ou plein). Vos projets restent consultables mais certains jeux peuvent
          être vides.
        </p>
      )}
      <SessionSync />
      {children}
    </>
  );
}
