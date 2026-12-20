"use client";

import { Ban, CheckCircle2, Gauge } from "lucide-react";
import { roleGuides, type RoleGuide, type RoleKey } from "@/lib/monitoring/roles";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const GROUP_TITLE: Record<RoleGuide["group"], () => string> = {
  organisation: () => tr("Membres de l'organisation", "Organisation members"),
  field: () => tr("Équipe de terrain (téléphone, code d'accès)", "Field team (phone, access code)"),
  platform: () => tr("Équipe DataClira", "DataClira team"),
};

/**
 * Rôles et droits : pour chaque rôle, ce qu'il mesure et pourquoi, ce qu'il peut faire,
 * ce qui lui est interdit. Le rôle de la personne est déplié et marqué.
 */
export function RoleGuidePanel({ groups, current }: { groups: Array<RoleGuide["group"]>; current?: RoleKey | null }) {
  const roles = roleGuides().filter((role) => groups.includes(role.group));
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-sm text-muted-foreground">
        {tr(
          "Chaque rôle voit les mesures utiles à ses décisions, et rien de plus. Les droits sont appliqués par la base de données elle-même : cette page les décrit, elle ne les accorde pas.",
          "Each role sees the measures that matter for its decisions, and nothing more. Rights are enforced by the database itself: this page describes them, it does not grant them.",
        )}
      </p>
      {groups.map((group) => (
        <section key={group} className="space-y-3">
          <h3 className="text-base font-semibold">{GROUP_TITLE[group]()}</h3>
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {roles
              .filter((role) => role.group === group)
              .map((role) => (
                <details key={role.key} open={role.key === current} className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="font-semibold">{role.label}</span>
                      {role.key === current ? (
                        <span className="ml-2 rounded-md bg-cyan-500/10 px-1.5 py-0.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                          {tr("Votre rôle", "Your role")}
                        </span>
                      ) : null}
                      <span className="block text-sm text-muted-foreground">{role.summary}</span>
                    </span>
                    <span className="text-xs text-muted-foreground group-open:hidden">{tr("Détails", "Details")}</span>
                  </summary>
                  <div className="grid gap-6 px-4 pb-5 pt-1 lg:grid-cols-[2fr_1fr_1fr]">
                    <div>
                      <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                        <Gauge className="size-4 text-muted-foreground" aria-hidden />
                        {tr("Ce qu'il mesure, et pourquoi", "What it measures, and why")}
                      </h4>
                      <ul className="space-y-2 text-sm">
                        {role.measures.map((measure) => (
                          <li key={measure.what}>
                            <span className="font-semibold">{measure.what}</span>
                            <span className="block text-muted-foreground">{measure.why}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <RuleList title={tr("Ce qu'il peut faire", "What it can do")} items={role.actions} kind="can" />
                    <RuleList title={tr("Ce qu'il ne peut pas faire", "What it cannot do")} items={role.never} kind="cannot" />
                  </div>
                </details>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function RuleList({ title, items, kind }: { title: string; items: string[]; kind: "can" | "cannot" }) {
  const Icon = kind === "can" ? CheckCircle2 : Ban;
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold">{title}</h4>
      <ul className="space-y-1.5 text-sm">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <Icon className={cn("mt-0.5 size-4 shrink-0", kind === "can" ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400")} aria-hidden />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
