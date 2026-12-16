"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { adminApi } from "@/components/collect/admin-api";
import type { AdminInit } from "@/lib/collect/cloud/admin";

/** Appel à l'espace chercheur : serveur local (défaut) ou Supabase (comptes cloud). */
export type AdminCall = <T>(path: string, init?: AdminInit) => Promise<T>;

export type CollectMode = "local" | "cloud";

const CollectApiContext = createContext<{ api: AdminCall; mode: CollectMode }>({ api: adminApi, mode: "local" });

export function CollectApiProvider({ api, mode, children }: { api: AdminCall; mode: CollectMode; children: ReactNode }) {
  const value = useMemo(() => ({ api, mode }), [api, mode]);
  return <CollectApiContext value={value}>{children}</CollectApiContext>;
}

export function useAdminApi(): AdminCall {
  return useContext(CollectApiContext).api;
}

export function useCollectMode(): CollectMode {
  return useContext(CollectApiContext).mode;
}
