import { BadgeCheck } from "lucide-react";
import { tipProps } from "@/components/ui/action-tip";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Badge « Organisation vérifiée » : identité contrôlée par l'équipe DataClira
 * (nom légal, enregistrement, site officiel). `compact` : icône seule, avec nom accessible.
 */
export function VerifiedBadge({ compact = false, className }: { compact?: boolean; className?: string }) {
  const label = tr("Organisation vérifiée", "Verified organisation");
  const tip = tr(
    "Identité de l'organisation contrôlée par l'équipe DataClira (nom légal, enregistrement, site officiel).",
    "Organisation identity checked by the DataClira team (legal name, registration, official website).",
  );
  if (compact) {
    return (
      <span role="img" aria-label={label} {...tipProps(tip)} className={cn("inline-flex shrink-0 text-sky-600 dark:text-sky-400", className)}>
        <BadgeCheck className="size-4" aria-hidden />
      </span>
    );
  }
  return (
    <span
      {...tipProps(tip)}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:text-sky-200",
        className,
      )}
    >
      <BadgeCheck className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}
