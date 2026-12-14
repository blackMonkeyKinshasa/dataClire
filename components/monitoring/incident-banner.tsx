"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

type Incident = { id: string; title: string; severity: string; public_message: string | null };

/** Incident publié par l'équipe DataClira : bandeau pour les personnes connectées. */
export function IncidentBanner() {
  const [incidents, setIncidents] = useState<Incident[]>([]);

  useEffect(() => {
    if (!isCloudAuthEnabled()) return;
    let active = true;
    const supabase = createClient();
    async function load() {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase.rpc("active_incidents");
      if (active) setIncidents((data ?? []) as Incident[]);
    }
    void load();
    const timer = window.setInterval(() => void load(), 5 * 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  if (!incidents.length) return null;
  return (
    <div role="status" className="space-y-1 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm">
      {incidents.map((incident) => (
        <p key={incident.id} className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          <span>
            <strong className="font-semibold">{tr("Incident en cours :", "Ongoing incident:")}</strong> {incident.title}
            {incident.public_message ? ` — ${incident.public_message}` : ""}
          </span>
        </p>
      ))}
    </div>
  );
}
