import { Brain } from "lucide-react";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="rounded-xl bg-gradient-to-tr from-cyan-500 to-indigo-600 p-2 shadow-lg shadow-cyan-500/20">
        <Brain className="size-5 text-white" />
      </div>
      {!compact && (
        <div>
          <p className="flex items-center gap-2 text-sm font-extrabold tracking-tight">
            DataClira
            <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-cyan-600 dark:text-cyan-400">
              Open Science
            </span>
          </p>
          <p className="text-[11px] text-muted-foreground">
            {tr("Données nutritionnelles 6–59 mois", "Nutrition data, 6–59 months")}
          </p>
        </div>
      )}
    </div>
  );
}
