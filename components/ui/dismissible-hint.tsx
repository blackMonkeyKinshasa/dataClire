"use client";

import { useCallback, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { Check, Info, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Messages d'explication de toute l'application : chacun se ferme avec « J'ai compris »
 * et ne revient plus dans ce navigateur. La FAQ permet de tous les réafficher.
 * Réservé aux explications : un état (erreur, retard, élément à corriger) reste affiché.
 */
const PREFIX = "dataclira:hint:";
const EVENT = "dataclira:hints";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function isDismissed(id: string): boolean {
  try {
    return window.localStorage.getItem(PREFIX + id) === "1";
  } catch {
    return false;
  }
}

/** Côté serveur, le message est tenu pour fermé : il n'apparaît pas puis disparaît chez ceux qui l'ont lu. */
export function useHintDismissed(id: string) {
  const dismissed = useSyncExternalStore(
    subscribe,
    () => isDismissed(id),
    () => true,
  );
  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(PREFIX + id, "1");
    } catch {
      // stockage indisponible : le message se ferme pour cette page seulement
    }
    window.dispatchEvent(new Event(EVENT));
  }, [id]);
  return [dismissed, dismiss] as const;
}

/** Nombre de messages fermés dans ce navigateur. */
export function dismissedHintCount(): number {
  try {
    return Object.keys(window.localStorage).filter((key) => key.startsWith(PREFIX)).length;
  } catch {
    return 0;
  }
}

/** Réaffiche tous les messages d'explication fermés. */
export function restoreHints() {
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
  } catch {
    // rien à faire
  }
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Explication d'une fonctionnalité, même dessin partout : encadré cyan discret,
 * pictogramme, texte, « J'ai compris » (couleur primaire). `inline` : version serrée
 * pour l'intérieur d'une carte ; `card` : encadré de page, avec titre possible.
 */
export function DismissibleHint({
  id,
  icon: Icon = Info,
  title,
  children,
  action,
  variant = "card",
  className,
  testId,
}: {
  /** Clé stable et unique du message (« organisation-solo »). */
  id: string;
  /** Pictogramme du message ; par défaut « i » d'information. */
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title?: ReactNode;
  children: ReactNode;
  /** Bouton d'action placé avant « J'ai compris ». */
  action?: ReactNode;
  /** `card` : encadré de page ; `inline` : encadré serré dans une carte. */
  variant?: "card" | "inline";
  className?: string;
  testId?: string;
}) {
  const [dismissed, dismiss] = useHintDismissed(id);
  if (dismissed) return null;
  const inline = variant === "inline";
  return (
    <div
      role="note"
      data-hint={id}
      data-testid={testId}
      className={cn(
        "flex flex-wrap items-start rounded-lg border border-cyan-600/25 bg-cyan-500/[0.06] text-sm dark:border-cyan-400/25 dark:bg-cyan-400/[0.07]",
        inline ? "gap-x-2.5 gap-y-2 px-3 py-2.5" : "gap-3 rounded-xl p-4",
        className,
      )}
    >
      <Icon className={cn("shrink-0 text-cyan-700 dark:text-cyan-400", inline ? "mt-0.5 size-4" : "mt-0.5 size-5")} aria-hidden />
      <div className="min-w-0 flex-1 basis-48">
        {title ? <p className="font-semibold text-foreground">{title}</p> : null}
        <div className={cn("text-muted-foreground", title ? "mt-0.5" : undefined)}>{children}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {action}
        <Button type="button" size="sm" className={inline ? "h-8 px-3 text-xs" : undefined} onClick={dismiss}>
          <Check aria-hidden />
          {tr("J'ai compris", "Got it")}
        </Button>
      </div>
    </div>
  );
}

/** « Réafficher les messages d'aide » : visible seulement s'il y en a de fermés. */
export function RestoreHintsButton({ className }: { className?: string }) {
  const count = useSyncExternalStore(subscribe, dismissedHintCount, () => 0);
  if (!count) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={className}
      tip={tr("Les messages d'explication fermés avec « J'ai compris » reviennent", "Messages closed with “Got it” come back")}
      onClick={() => {
        restoreHints();
        toast.success(tr(`${count} message(s) d'aide réaffiché(s).`, `${count} help message(s) shown again.`));
      }}
    >
      <RotateCcw aria-hidden />
      {tr(`Réafficher les messages d'aide (${count})`, `Show help messages again (${count})`)}
    </Button>
  );
}
