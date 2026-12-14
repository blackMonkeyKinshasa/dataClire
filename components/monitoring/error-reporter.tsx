"use client";

import { useEffect } from "react";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { createClient } from "@/lib/supabase/client";

/**
 * Erreurs JavaScript non rattrapées → `report_client_event` (personnes connectées).
 * Seulement le type et le message (tronqué), jamais de données ; 10 envois par page au plus.
 * La base plafonne aussi (30 par heure et par personne).
 */
export function ErrorReporter() {
  useEffect(() => {
    if (!isCloudAuthEnabled()) return;
    const supabase = createClient();
    let sent = 0;
    const seen = new Set<string>();

    async function report(code: string, message: string) {
      const key = `${code}:${message}`;
      if (sent >= 10 || seen.has(key)) return;
      seen.add(key);
      sent += 1;
      const { data } = await supabase.auth.getSession();
      if (!data.session || data.session.user.is_anonymous) return;
      await supabase.rpc("report_client_event", {
        p_level: "error",
        p_code: code,
        p_message: message.slice(0, 500),
        p_context: { path: window.location.pathname },
        p_release: process.env.NEXT_PUBLIC_RELEASE ?? null,
      });
    }

    function onError(event: ErrorEvent) {
      const name = event.error instanceof Error ? event.error.name : "Error";
      void report(`web.${name.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 40)}`, event.message || name);
    }
    function onRejection(event: PromiseRejectionEvent) {
      const reason = event.reason;
      const message = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "rejet de promesse";
      void report("web.unhandled_rejection", message);
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
