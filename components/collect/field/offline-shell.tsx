"use client";

import { useEffect } from "react";

/**
 * Installe le service worker de l'application enquêteur : l'application s'ouvre
 * ensuite sans réseau. Les navigateurs ne l'autorisent qu'en https (ou sur
 * localhost) ; en test sur le réseau local en http, l'application fonctionne
 * hors ligne tant que la page reste ouverte, mais ne se recharge pas sans réseau.
 */
export function OfflineShell() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    let cancelled = false;
    navigator.serviceWorker
      .register("/collect-sw.js", { scope: "/collect", updateViaCache: "none" })
      .then(async () => {
        const registration = await navigator.serviceWorker.ready;
        if (cancelled) return;
        // Les fichiers déjà chargés par cette page sont mis de côté pour l'ouverture hors ligne.
        const urls = performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((url) => url.startsWith(location.origin) && !url.includes("/api/"));
        registration.active?.postMessage({ type: "cache-urls", urls: [...urls, location.origin + "/collect"] });
      })
      .catch(() => {
        // Sans service worker, la saisie et l'envoi fonctionnent quand même.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
