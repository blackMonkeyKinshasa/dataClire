"use client";

import { SpellcheckLayer } from "@/components/i18n/spellcheck-layer";
import { Fragment, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Languages } from "lucide-react";
import { getLocale, initLocale, setLocale, subscribeLocale, tr, type Locale } from "@/lib/i18n";
import { tipProps } from "@/components/ui/action-tip";
import { cn } from "@/lib/utils";

/** Langue courante, pour les composants qui en dépendent hors re-montage. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, () => "fr");
}

/**
 * Applique la langue mémorisée après l'hydratation, puis re-monte l'arbre à chaque
 * changement de langue : tous les `tr()` sont relus, y compris hors composants.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  useEffect(() => {
    initLocale();
  }, []);
  return (
    <Fragment key={locale}>
      <SpellcheckLayer />
      {children}
    </Fragment>
  );
}

export function LanguageSwitch({ className }: { className?: string }) {
  const locale = useLocale();
  return (
    <div
      role="group"
      aria-label={tr("Langue", "Language")}
      className={cn("inline-flex items-center gap-0.5 rounded-xl border border-border p-0.5 text-xs", className)}
    >
      <Languages className="mx-1 size-3.5 text-muted-foreground" aria-hidden />
      {(["fr", "en"] as const).map((item) => (
        <button
          key={item}
          type="button"
          lang={item}
          aria-pressed={locale === item}
          {...tipProps(item === "fr" ? "Afficher l'application en français" : "Show the app in English")}
          onClick={() => setLocale(item)}
          className={cn(
            "min-h-8 rounded-lg px-2 font-semibold uppercase",
            locale === item ? "bg-cyan-500 text-slate-950" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
