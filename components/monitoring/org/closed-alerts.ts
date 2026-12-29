"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { OrgAlert } from "./data";

/**
 * Alertes du tableau de bord fermées par la personne, dans ce navigateur. Une alerte fermée
 * revient si elle s'aggrave (la gravité fait partie de la clé) ou si elle réapparaît après
 * avoir été résolue (`forgetResolvedAlerts`).
 */
const PREFIX = "dataclira:alerts:";
const EVENT = "dataclira:alerts";

export const alertKey = (alert: OrgAlert) => `${alert.severity}|${alert.code}|${alert.entity_id ?? ""}`;

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function read(orgId: string): string {
  try {
    return window.localStorage.getItem(PREFIX + orgId) ?? "";
  } catch {
    return "";
  }
}

const parse = (value: string) => new Set(value ? value.split("\n") : []);

function write(orgId: string, keys: Iterable<string>) {
  const value = [...keys].join("\n");
  try {
    if (value) window.localStorage.setItem(PREFIX + orgId, value);
    else window.localStorage.removeItem(PREFIX + orgId);
  } catch {
    // stockage indisponible : l'alerte reste affichée
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Oublie les fermetures d'alertes résolues : si le problème revient, l'alerte aussi. */
export function forgetResolvedAlerts(orgId: string, alerts: OrgAlert[]) {
  // Liste vide : aussi le cas d'une lecture en échec, on ne touche à rien.
  if (!alerts.length) return;
  const present = new Set(alerts.map(alertKey));
  const closed = parse(read(orgId));
  const kept = [...closed].filter((key) => present.has(key));
  if (kept.length !== closed.size) write(orgId, kept);
}

export function useOrgAlerts(orgId: string, alerts: OrgAlert[]) {
  const stored = useSyncExternalStore(subscribe, () => read(orgId), () => "");
  return useMemo(() => {
    const closed = parse(stored);
    const open = alerts.filter((alert) => !closed.has(alertKey(alert)));
    return {
      open,
      closedCount: alerts.length - open.length,
      close: (items: OrgAlert[]) => write(orgId, new Set([...closed, ...items.map(alertKey)])),
      reopen: () => write(orgId, []),
    };
  }, [alerts, orgId, stored]);
}
