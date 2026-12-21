"use client";

import { useEffect, useRef } from "react";
import { collectLiveConnected, onCollectChange, onCollectLiveStatus } from "@/lib/collect/cloud/live";

/** Relecture périodique sans temps réel. */
export const LIVE_RELOAD_MS = 8_000;
/** Avec le temps réel ouvert : simple filet de sécurité. */
export const LIVE_RELOAD_REALTIME_MS = 60_000;
/** Plusieurs signaux rapprochés (lot de fiches) → une seule relecture. */
const SIGNAL_DEBOUNCE_MS = 400;
/**
 * La base n'envoie qu'un signal « fiches » toutes les 3 s par projet (ADR 0031) : une
 * relecture de plus, peu après la rafale, attrape les fiches arrivées sans signal.
 */
export const SIGNAL_TRAILING_MS = 3_500;

/**
 * Garde un écran de suivi à jour sans recharger la page :
 * - aussitôt qu'un signal temps réel arrive (mode cloud, `lib/collect/cloud/live.ts`),
 *   puis une fois encore peu après (signaux regroupés par la base) ;
 * - sinon toutes les quelques secondes tant que l'onglet est visible ;
 * - et tout de suite au retour sur l'onglet ou du réseau.
 * En arrière-plan, rien ne tourne. Une relecture à la fois ; un signal reçu pendant une
 * relecture en déclenche une autre juste après.
 */
export function useLiveReload(reload: () => Promise<unknown>, enabled = true) {
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  }, [reload]);

  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    let again = false;
    let timer: number | undefined;
    let debounce: number | undefined;
    let trailing: number | undefined;
    const run = async () => {
      if (document.visibilityState !== "visible") return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        await latest.current();
      } finally {
        busy = false;
        if (again) {
          again = false;
          void run();
        }
      }
    };
    const start = () => {
      window.clearInterval(timer);
      timer = window.setInterval(() => void run(), collectLiveConnected() ? LIVE_RELOAD_REALTIME_MS : LIVE_RELOAD_MS);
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
    const onSignal = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => void run(), SIGNAL_DEBOUNCE_MS);
      window.clearTimeout(trailing);
      trailing = window.setTimeout(() => void run(), SIGNAL_TRAILING_MS);
    };
    start();
    const stopSignal = onCollectChange(onSignal);
    const stopStatus = onCollectLiveStatus(start);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(debounce);
      window.clearTimeout(trailing);
      stopSignal();
      stopStatus();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [enabled]);
}
