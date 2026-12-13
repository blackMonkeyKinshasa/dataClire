import { useId } from "react";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Marque DataClira : la lettre D, avec une courbe de croissance qui monte.
 * Même dessin que l'icône d'onglet (`app/icon.svg`).
 */
export function LogoMark({ className }: { className?: string }) {
  const gradient = useId();
  return (
    <svg viewBox="0 0 64 64" className={cn("size-9 shrink-0", className)} aria-hidden focusable="false">
      <defs>
        <linearGradient id={gradient} x1="0" y1="64" x2="64" y2="0" gradientUnits="userSpaceOnUse">
          <stop stopColor="#06b6d4" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradient})`} />
      <path d="M19 15h11a17 17 0 0 1 0 34H19z" stroke="#fff" strokeWidth="5" fill="none" strokeLinejoin="round" />
      <path
        d="M24 41c4 0 6-3 8.5-7s4.5-7 9-7.5"
        stroke="#a5f3fc"
        strokeWidth="3.5"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="41.5" cy="26.5" r="3.6" fill="#fff" />
    </svg>
  );
}

export function Logo({ compact = false, badge = true, className }: { compact?: boolean; badge?: boolean; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <LogoMark className="shrink-0 shadow-lg shadow-cyan-500/20 rounded-[10px]" />
      {compact ? (
        <span className="sr-only">DataClira</span>
      ) : (
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-extrabold tracking-tight">
            <span>
              Data<span className="text-cyan-600 dark:text-cyan-400">Clira</span>
            </span>
            {badge && <span className="hidden whitespace-nowrap rounded-md sm:inline border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-cyan-600 dark:text-cyan-400">
              Open Science
            </span>}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">
            {tr("Données nutritionnelles 6–59 mois", "Nutrition data, 6–59 months")}
          </p>
        </div>
      )}
    </div>
  );
}
