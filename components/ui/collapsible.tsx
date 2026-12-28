"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Blocs repliables de toute l'application : même bouton « Replier / Afficher »,
 * même mémoire. Le choix est gardé dans ce navigateur (tous projets confondus) :
 * un bloc fermé reste fermé tant qu'on ne le rouvre pas.
 */
const PREFIX = "dataclira:open:";
const EVENT = "dataclira:collapsible";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

/** Ouvert / fermé, mémorisé sous `key`. Côté serveur : `defaultOpen`. */
export function usePersistentOpen(key: string, defaultOpen = true) {
  const stored = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const open = stored === null ? defaultOpen : stored === "1";
  const setOpen = useCallback(
    (value: boolean) => {
      try {
        window.localStorage.setItem(PREFIX + key, value ? "1" : "0");
      } catch {
        // stockage indisponible (navigation privée stricte) : le bloc suit le clic sans mémoire
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [open, setOpen] as const;
}

/** Bouton « Replier / Afficher ». `iconOnly` : version discrète pour un bandeau dense. */
export function CollapseToggle({
  open,
  onToggle,
  controls,
  name,
  iconOnly = false,
  quiet = false,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
  /** Ce qui est replié, pour la bulle et les lecteurs d'écran (« la matrice »). */
  name: string;
  iconOnly?: boolean;
  /** Sans cadre : le bouton s'efface derrière le contenu de la carte. */
  quiet?: boolean;
  className?: string;
}) {
  const label = open ? tr(`Replier ${name}`, `Collapse ${name}`) : tr(`Afficher ${name}`, `Show ${name}`);
  return (
    <Button
      type="button"
      variant={iconOnly || quiet ? "ghost" : "outline"}
      size="sm"
      className={cn(iconOnly && "size-8 px-0 pointer-coarse:size-11", className)}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={iconOnly ? label : undefined}
      tip={
        open
          ? tr(`${label} pour gagner de la place. Votre choix est gardé.`, `${label} to save space. Your choice is kept.`)
          : label
      }
      onClick={onToggle}
    >
      <ChevronDown className={cn("size-4 motion-safe:transition-transform", open && "rotate-180")} aria-hidden />
      {!iconOnly && (open ? tr("Replier", "Collapse") : tr("Afficher", "Show"))}
    </Button>
  );
}

/**
 * Carte repliable : une ligne de titre toujours visible (titre, résumé, bouton),
 * le contenu dessous quand elle est ouverte.
 */
export function CollapsibleCard({
  storageKey,
  icon: Icon,
  title,
  name,
  summary,
  defaultOpen = true,
  forceOpen = false,
  className,
  bodyClassName,
  children,
  ...rest
}: {
  storageKey: string;
  /** En-tête de section : pictogramme, titre et résumé l'un sous l'autre, filet dessous. */
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: ReactNode;
  /** Nom court de la carte, pour le bouton (« les outils de renommage »). */
  name: string;
  /** Résumé à droite du titre (toujours visible, utile surtout replié). */
  summary?: ReactNode;
  defaultOpen?: boolean;
  /** Ouvre la carte sans toucher au choix mémorisé (ex. une recherche en cours). */
  forceOpen?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
} & Omit<React.ComponentProps<"div">, "title" | "children">) {
  const [remembered, setOpen] = usePersistentOpen(storageKey, defaultOpen);
  const open = remembered || forceOpen;
  const bodyId = `collapsible-${storageKey}`;
  const bodyRef = useRef<HTMLDivElement>(null);
  // Replié : contenu gardé dans la page avec hidden="until-found", pour que la
  // recherche du navigateur (Ctrl+F) le trouve et l'ouvre. React ne connaît pas
  // cette valeur (il écrirait hidden="") : on la pose sur l'élément après le rendu.
  // Navigateurs sans until-found : l'attribut vaut un simple « hidden ».
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (open) body.removeAttribute("hidden");
    else body.setAttribute("hidden", "until-found");
  }, [open]);
  // La recherche a révélé le contenu : la carte passe « ouverte ».
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const reveal = () => setOpen(true);
    body.addEventListener("beforematch", reveal);
    return () => body.removeEventListener("beforematch", reveal);
  }, [setOpen]);
  return (
    <Card
      className={cn("p-5", className, !open && "py-3")}
      data-collapsible={storageKey}
      data-open={open}
      {...rest}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {Icon ? (
          <>
            <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-cyan-600/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400">
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              {title}
              {summary ? <div className="mt-0.5 min-w-0 text-xs text-muted-foreground">{summary}</div> : null}
            </div>
          </>
        ) : (
          <>
            <div className="min-w-0">{title}</div>
            {summary ? <div className="min-w-0 text-xs text-muted-foreground">{summary}</div> : null}
          </>
        )}
        <CollapseToggle
          open={open}
          onToggle={() => setOpen(!open)}
          controls={bodyId}
          name={name}
          quiet={Boolean(Icon)}
          className="ml-auto"
        />
      </div>
      {/* Aucun style sur l'élément masqué : marges et espacements sur l'enveloppe intérieure. */}
      <div id={bodyId} ref={bodyRef} hidden={!open}>
        <div className={cn("mt-3 space-y-4", Icon && "mt-4 border-t border-border pt-4", bodyClassName)}>{children}</div>
      </div>
    </Card>
  );
}
