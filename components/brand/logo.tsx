import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Marque Moko : la lettre M, qui est aussi une personne aux bras levés.
 * « Moko » veut dire « un » en lingala : une personne, une fiche, une donnée.
 * Même dessin que l'icône d'onglet (`app/icon.svg`) et `public/brand/moko-logo.svg`.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-9 shrink-0", className)} aria-hidden focusable="false">
      <rect width="64" height="64" rx="15" fill="#0e7490" />
      <path d="M15 47V25L32 41 49 25V47" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="19.5" r="6" fill="#67e8f9" />
    </svg>
  );
}

export function Logo({ compact = false, badge = false, className }: { compact?: boolean; badge?: boolean; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <LogoMark className="shrink-0 rounded-[10px]" />
      {compact ? (
        <span className="sr-only">Moko</span>
      ) : (
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-base font-semibold leading-tight tracking-tight">
            <span>
              Moko
            </span>
            {badge && <span className="hidden whitespace-nowrap rounded-md sm:inline border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-cyan-600 dark:text-cyan-400">
              Open Science
            </span>}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">
            {tr("Données de recherche, sans code", "Research data, no code")}
          </p>
        </div>
      )}
    </div>
  );
}
