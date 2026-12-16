import type { ReactNode } from "react";
import { EmptyIllustration } from "@/components/brand/illustrations";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  title: string;
  description?: ReactNode;
  /** Bouton ou lien pour sortir de l'état vide (créer, importer…). */
  action?: ReactNode;
  className?: string;
  /** Version compacte, pour l'intérieur d'une carte ou d'un tableau. */
  compact?: boolean;
};

/**
 * « Pas encore de données » : illustration animée (immobile si mouvement réduit),
 * un titre, une phrase et l'action utile. `role="status"` pour l'annoncer sans voler le focus.
 */
export function EmptyState({ title, description, action, className, compact = false }: EmptyStateProps) {
  return (
    <div role="status" className={cn("flex flex-col items-center text-center", compact ? "gap-2 py-6" : "gap-3 py-10", className)}>
      <EmptyIllustration className={compact ? "h-20 w-auto" : "h-28 w-auto"} />
      <p className={cn("font-bold text-foreground", compact ? "text-sm" : "text-base")}>{title}</p>
      {description ? <p className="max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
