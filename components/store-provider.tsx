"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { SessionSync } from "@/components/auth/session-sync";
import { LogoMark } from "@/components/brand/logo";
import { tr } from "@/lib/i18n";
import { isCloudAuthEnabled, isLocalOnlyMode } from "@/lib/auth/mode";
import { finishLeaving } from "@/lib/auth/session";
import { loadWasmKernels } from "@/lib/engine/kernels";
import { openWorkspace, useAppStore } from "@/lib/store/app-store";
import { createClient } from "@/lib/supabase/client";
import { installCloudAutosync } from "@/lib/cloud/autosync";

/** Compte connecté d'après la session enregistrée (sans appel réseau). */
async function sessionUserId(): Promise<string | null> {
  if (!isCloudAuthEnabled()) return null;
  try {
    const { data } = await createClient().auth.getSession();
    const user = data.session?.user;
    return user && !user.is_anonymous ? user.id : null;
  } catch {
    return null;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  // Faux pendant un changement de compte : ne jamais montrer les projets d'un autre compte.
  const hydrated = useAppStore((state) => state.hydrated);
  const [failed, setFailed] = useState(false);
  // Seul le studio affiche des projets : ailleurs (connexion, accueil…), la page reste en
  // place pendant le changement de compte au lieu d'être démontée puis remontée.
  const pathname = usePathname();
  const inStudio = pathname === "/app" || pathname.startsWith("/app/");

  // Déconnexion : le profil disparaît avec le studio, avant la première image de la page d'arrivée.
  useLayoutEffect(() => finishLeaving(), [pathname]);

  useEffect(() => {
    let cancelled = false;
    // Statistiques de l'EDA : noyaux Rust/WASM en arrière-plan (repli JS sinon).
    void loadWasmKernels();
    (async () => {
      try {
        // Espace local du compte connecté (ADR 0028), puis tables brutes (binaire
        // IndexedDB) ; le nettoyage repart en arrière-plan, l'interface n'attend pas.
        await openWorkspace(await sessionUserId());
        // Projets cloud : enregistrement automatique du travail (ADR 0028).
        if (isCloudAuthEnabled()) installCloudAutosync();
      } catch (error) {
        console.error("DataClira: restauration locale impossible", error);
        if (!cancelled) setFailed(true);
      }
      const state = useAppStore.getState();
      if (isLocalOnlyMode() && !state.user) {
        state.signIn({
          email: "local@dataclira.demo",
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

  if (!ready || (!hydrated && inStudio)) {
    return (
      <div
        role="status"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background text-sm text-muted-foreground"
      >
        <LogoMark className="size-16 animate-pulse rounded-xl" />
        <p className="text-xl font-semibold text-foreground">
          Data<span className="text-cyan-600 dark:text-cyan-400">Clira</span>
        </p>
        <p>{tr("Chargement de vos projets…", "Loading your projects…")}</p>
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
