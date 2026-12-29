import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SectionIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const TILE_TONES = {
  cyan: "border-cyan-600/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
  amber: "border-amber-600/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  emerald: "border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  slate: "border-border bg-muted text-muted-foreground",
};

/** Pictogramme de section dans un carré discret : cyan par défaut, une autre teinte seulement pour un état. */
export function IconTile({ icon: Icon, tone = "cyan", className }: { icon: SectionIcon; tone?: keyof typeof TILE_TONES; className?: string }) {
  return (
    <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg border", TILE_TONES[tone], className)}>
      <Icon className="size-5" aria-hidden />
    </span>
  );
}

/**
 * En-tête de section commun à toute l'application : pictogramme, titre, explication,
 * actions à droite. Même dessin que les cartes repliables (`CollapsibleCard icon`).
 * `title` est l'élément de titre (h1…h4), pour garder l'ordre des niveaux de la page.
 */
export function SectionHeader({
  icon,
  title,
  children,
  actions,
  divider = false,
  className,
}: {
  icon: SectionIcon;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** Filet sous l'en-tête, quand du contenu suit dans la même carte. */
  divider?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start gap-x-3 gap-y-3", divider && "border-b border-border pb-4", className)}>
      <IconTile icon={icon} />
      <div className={cn("min-w-0 flex-1 basis-56", !children && "self-center")}>
        {title}
        {children ? <div className="mt-0.5 max-w-prose space-y-1 text-xs text-muted-foreground">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
