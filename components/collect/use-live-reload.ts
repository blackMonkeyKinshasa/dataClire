"use client";

import { useEffect, useRef } from "react";

/** Délai entre deux relectures quand la page est affichée. */
export const LIVE_RELOAD_MS = 8_000;

/**
 * Garde un écran de suivi à jour sans recharger la page : relit les données toutes les
 * quelques secondes tant que l'onglet est visible, et tout de suite au retour sur
 * l'onglet ou du réseau. En arrière-plan, rien ne tourne (batterie, quotas).
 * Une relecture à la fois : si la précédente n'est pas finie, on saute un tour.
 */
export function useLiveReload(reload: () => Promise<unknown>, enabled = true, intervalMs = LIVE_RELOAD_MS) {
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  }, [reload]);

  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    let timer: number | undefined;
    const run = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        await latest.current();
      } finally {
        busy = false;
      }
    };
    const start = () => {
      window.clearInterval(timer);
      timer = window.setInterval(() => void run(), intervalMs);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void run();
        start();
      } else {
        window.clearInterval(timer);
      }
    };
    const onOnline = () => void run();
    start();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [enabled, intervalMs]);
}
