"use client";

/**
 * Signal « la collecte du projet a changé », poussé par Supabase Realtime (canal privé
 * `collect:{projet}`, migration 20261216110000_collect_live.sql). Le message ne contient
 * aucune donnée : les écrans relisent avec leurs droits (RLS). Sans Realtime (réseau,
 * Supabase local), la relecture périodique de `useLiveReload` suffit.
 */
import { createClient } from "@/lib/supabase/client";

type Listener = () => void;
const changeListeners = new Set<Listener>();
const statusListeners = new Set<Listener>();
let connected = false;

export function onCollectChange(listener: Listener) {
  changeListeners.add(listener);
  return () => void changeListeners.delete(listener);
}

/** Vrai quand le canal temps réel est ouvert : la relecture périodique peut ralentir. */
export function collectLiveConnected() {
  return connected;
}

export function onCollectLiveStatus(listener: Listener) {
  statusListeners.add(listener);
  return () => void statusListeners.delete(listener);
}

function setConnected(value: boolean) {
  if (connected === value) return;
  connected = value;
  for (const listener of statusListeners) listener();
}

/** Écoute le projet ; renvoie la fonction d'arrêt. */
export function listenCollectProject(projectId: string) {
  const supabase = createClient();
  let stopped = false;
  let channel: ReturnType<typeof supabase.channel> | null = null;
  void (async () => {
    // Canal privé : Realtime vérifie la politique de realtime.messages avec ce jeton.
    await supabase.realtime.setAuth();
    if (stopped) return;
    channel = supabase
      .channel(`collect:${projectId}`, { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => {
        for (const listener of changeListeners) listener();
      })
      .subscribe((status) => setConnected(status === "SUBSCRIBED"));
  })().catch(() => setConnected(false));
  return () => {
    stopped = true;
    setConnected(false);
    if (channel) void supabase.removeChannel(channel);
  };
}
