import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SectionIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** Pictogramme de section dans un carré cyan discret. */
export function IconTile({ icon: Icon, className }: { icon: SectionIcon; className?: string }) {
  return (
    <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg border border-cyan-600/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400", className)}>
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
