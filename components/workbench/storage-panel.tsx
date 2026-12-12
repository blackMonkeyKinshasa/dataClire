"use client";

import { useCallback, useEffect, useState } from "react";
import { HardDrive, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn, formatBytes } from "@/lib/utils";
import { tr } from "@/lib/i18n";

interface StorageInfo {
  usage: number;
  quota: number;
  persisted: boolean;
  supported: boolean;
}

async function readStorage(): Promise<StorageInfo> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage?.estimate) return { usage: 0, quota: 0, persisted: false, supported: false };
  const [estimate, persisted] = await Promise.all([
    storage.estimate(),
    storage.persisted ? storage.persisted() : Promise.resolve(false),
  ]);
  return {
    usage: estimate.usage ?? 0,
    quota: estimate.quota ?? 0,
    persisted,
    supported: true,
  };
}

/**
 * Stockage local : les données ne quittent jamais l'appareil, donc leur durabilité
 * dépend du navigateur. Sans « stockage persistant », il peut purger IndexedDB en cas
 * de manque d'espace disque.
 */
export function StoragePanel({ refreshKey }: { refreshKey?: unknown }) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [asking, setAsking] = useState(false);

  const refresh = useCallback(() => {
    void readStorage().then(setInfo).catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    // Lecture d'un système externe (API Storage) : setState dans le callback asynchrone.
    let active = true;
    void readStorage()
      .then((next) => {
        if (active) setInfo(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [refreshKey]);

  async function protect() {
    if (!navigator.storage?.persist) return;
    setAsking(true);
    try {
      const granted = await navigator.storage.persist();
      if (granted) toast.success(tr("Stockage protégé : le navigateur ne l'effacera plus automatiquement.", "Storage protected: the browser will no longer erase it automatically."));
      else toast.message(tr("Le navigateur a refusé pour l'instant (il accorde souvent après quelques visites).", "The browser refused for now (it often agrees after a few visits)."));
    } finally {
      setAsking(false);
      refresh();
    }
  }

  if (!info?.supported) return null;
  const share = info.quota ? Math.min(100, (info.usage / info.quota) * 100) : 0;
  const tight = share > 80;

  return (
    <Card className="flex flex-wrap items-center gap-4 p-4">
      <HardDrive className="size-5 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
      <div className="min-w-[12rem] flex-1">
        <p className="text-sm font-semibold">{tr("Stockage local du navigateur", "Browser local storage")}</p>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={cn("h-full rounded-full", tight ? "bg-amber-600 dark:bg-amber-400" : "bg-cyan-600 dark:bg-cyan-400")}
            style={{ width: `${Math.max(share, 1)}%` }}
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {tr(
            `${formatBytes(info.usage)} utilisés sur ${formatBytes(info.quota)} disponibles`,
            `${formatBytes(info.usage)} used of ${formatBytes(info.quota)} available`,
          )}
          {tight ? tr(" — espace presque plein, supprimez un ancien projet.", " — almost full, delete an old project.") : "."}
        </p>
      </div>
      {info.persisted ? (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="size-4" aria-hidden />
          {tr("Protégé contre l'effacement automatique", "Protected from automatic erasing")}
        </p>
      ) : (
        <Button variant="outline" size="sm" tip={tr("Demander au navigateur de ne jamais effacer automatiquement vos projets enregistrés sur cet ordinateur", "Ask the browser never to erase your projects saved on this computer automatically")} onClick={() => void protect()} disabled={asking}>
          <ShieldCheck className="size-4" />
          {asking ? tr("Demande en cours…", "Asking…") : tr("Protéger mes données", "Protect my data")}
        </Button>
      )}
    </Card>
  );
}
