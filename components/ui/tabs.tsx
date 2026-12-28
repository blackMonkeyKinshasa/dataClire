"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { tipProps } from "@/components/ui/action-tip";
import { cn } from "@/lib/utils";

export type TabItem<K extends string> = { key: K; label: ReactNode; badge?: ReactNode; /** Bulle au survol et au clavier : ce que contient l'onglet. */ tip?: string };

/**
 * Onglets ARIA (Modern Web Guidance « tabs ») : un seul arrêt de tabulation, flèches
 * gauche/droite, Début/Fin ; la sélection suit le focus. Liste sur une seule ligne qui
 * défile si elle déborde ; onglet choisi souligné (pas la couleur seule).
 * Les panneaux non choisis ne sont pas rendus : leurs données sont lourdes.
 */
export function Tabs<K extends string>({
  label,
  items,
  value,
  onChange,
  children,
  className,
}: {
  label: string;
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const refs = useRef(new Map<K, HTMLButtonElement>());

  function select(key: K, moveFocus = false) {
    onChange(key);
    const tab = refs.current.get(key);
    if (moveFocus) tab?.focus();
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = items.findIndex((item) => item.key === value);
    const last = items.length - 1;
    const next =
      event.key === "ArrowRight" ? (index + 1) % items.length
      : event.key === "ArrowLeft" ? (index - 1 + items.length) % items.length
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : -1;
    if (next < 0) return;
    event.preventDefault();
    select(items[next].key, true);
  }

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex snap-x gap-1 overflow-x-auto border-b border-border [scrollbar-width:none]"
      >
        {items.map((item) => {
          const selected = item.key === value;
          return (
            <button
              key={item.key}
              ref={(node) => {
                if (node) refs.current.set(item.key, node);
                else refs.current.delete(item.key);
              }}
              type="button"
              role="tab"
              id={`${id}-${item.key}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(item.key)}
              {...(item.tip ? tipProps(item.tip) : {})}
              className={cn(
                "relative flex min-h-11 flex-none snap-start items-center gap-2 px-3 text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                "aria-selected:text-foreground aria-selected:after:absolute aria-selected:after:inset-x-2 aria-selected:after:bottom-0 aria-selected:after:border-b-2 aria-selected:after:border-cyan-600 dark:aria-selected:after:border-cyan-400",
              )}
            >
              {item.label}
              {item.badge != null ? (
                <span className="rounded-md bg-muted px-1.5 text-xs font-semibold text-foreground tabular-nums">{item.badge}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-labelledby={`${id}-${value}`} className="pt-6">
        {children}
      </div>
    </div>
  );
}
