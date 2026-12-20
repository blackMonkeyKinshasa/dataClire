"use client";

import { useEffect } from "react";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { createClient } from "@/lib/supabase/client";

const KEY = "dataclira-active-day";

/**
 * Jour actif (ADR 0015) : au plus un appel par jour et par navigateur, pour les comptes
 * connectés. La base ne garde que la date, jamais la page ni l'heure.
 */
export function ActivityPing() {
  useEffect(() => {
    if (!isCloudAuthEnabled()) return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(KEY) === today) return;
    } catch {
      // stockage indisponible : un appel par page, sans conséquence (la base dédoublonne)
    }
    const supabase = createClient();
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session || data.session.user.is_anonymous) return;
      const { error } = await supabase.rpc("record_activity");
      if (error) return;
      try {
        localStorage.setItem(KEY, today);
      } catch {
        // ignoré
      }
    });
  }, []);
  return null;
}
