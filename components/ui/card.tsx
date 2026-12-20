import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        // Fond plein : pas de flou décoratif (règle UI) ni de coût de peinture sous la grille.
        "min-w-0 rounded-xl border border-border bg-card text-card-foreground shadow-sm shadow-slate-900/5",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  tone = "cyan",
  ...props
}: React.ComponentProps<"span"> & { tone?: "cyan" | "indigo" | "amber" | "emerald" | "rose" | "slate" }) {
  const tones = {
    cyan: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20",
    indigo: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border-indigo-500/20",
    amber: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    rose: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20",
    slate: "bg-muted text-muted-foreground border-border",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2.5 py-0.5 text-[11px] font-semibold",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
