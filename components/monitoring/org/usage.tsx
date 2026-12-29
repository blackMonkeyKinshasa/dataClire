"use client";

import { ChartCard, DailyBars, EmptyChart, QuotaBar, ShareBar, dailyTable } from "@/components/monitoring/charts";
import { DataTable, StatusPill, fmt } from "@/components/monitoring/ui";
import { quota, splitPeriod, total } from "@/lib/monitoring/dashboard";
import { tr } from "@/lib/i18n";
import type { OrgBundle } from "./data";

const JOB_LABEL: Record<string, () => string> = {
  succeeded: () => tr("Réussies", "Succeeded"),
  failed: () => tr("En échec", "Failed"),
  running: () => tr("En cours", "Running"),
  queued: () => tr("En file", "Queued"),
  cancelled: () => tr("Annulées", "Cancelled"),
};

/** Consommation face aux quotas (avec projection), erreurs et tâches de calcul. */
export function OrgUsage({ bundle }: { bundle: OrgBundle }) {
  const d = bundle.dashboard;
  const usage = d.usage!;
  const month = usage.month_fraction;
  const { current } = splitPeriod(d.series, d.days);
  const rows: Array<{ key: string; label: string; counter: { used: number; limit: number | null }; monthly: boolean; format?: (v: number) => string; why: string }> = [
    { key: "submissions", label: tr("Fiches reçues ce mois", "Submissions this month"), counter: usage.submissions_month, monthly: true, why: tr("Repère de votre offre : aucune fiche n'est refusée au-delà.", "Your plan's reference volume: no submission is refused beyond it.") },
    { key: "storage", label: tr("Stockage", "Storage"), counter: usage.storage_bytes, monthly: false, format: (v) => fmt.bytes(v), why: tr("Fichiers bruts et versions des jeux de données.", "Raw files and dataset versions.") },
    { key: "rows", label: tr("Lignes de données", "Data rows"), counter: usage.rows, monthly: false, why: tr("Version courante de chaque jeu de données.", "Current version of each dataset.") },
    { key: "projects", label: tr("Projets", "Projects"), counter: usage.projects, monthly: false, why: tr("Projets non archivés.", "Non-archived projects.") },
    { key: "compute", label: tr("Calcul ce mois", "Compute this month"), counter: usage.compute_seconds_month, monthly: true, format: (v) => `${fmt.n(Math.round(v / 60))} min`, why: tr("Imports, profils, validations côté serveur.", "Server-side imports, profiles, validations.") },
    { key: "ai", label: tr("IA ce mois", "AI this month"), counter: usage.ai_tokens_month, monthly: true, why: tr("Jetons consommés par l'assistant.", "Tokens used by the assistant.") },
  ];
  const order = Object.keys(JOB_LABEL);
  const jobs = Object.entries(d.jobs ?? {})
    .sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map(([status, value]) => ({ label: JOB_LABEL[status]?.() ?? status, value: Number(value) }));

  return (
    <div className="space-y-6">
      <ChartCard
        title={tr("Consommation et limites de l'offre", "Usage and plan limits")}
        why={tr(
          `Le trait vertical montre où vous finirez le mois au rythme actuel (${Math.round(month * 100)} % du mois écoulé).`,
          `The vertical tick shows where you will end the month at the current pace (${Math.round(month * 100)}% of the month elapsed).`,
        )}
      >
        <div className="divide-y divide-border">
          {rows
            .filter((row) => row.counter.limit !== 0)
            .map((row) => {
              const state = quota(Number(row.counter.used), row.counter.limit, row.monthly ? month : undefined);
              return (
                <QuotaBar
                  key={row.key}
                  label={row.label}
                  used={Number(row.counter.used)}
                  limit={row.counter.limit}
                  ratio={state.ratio}
                  projected={state.projected}
                  state={state.state}
                  format={row.format}
                  why={row.why}
                />
              );
            })}
        </div>
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Erreurs par jour", "Errors per day")}
          why={tr("Erreurs de l'application rattachées à votre espace. Un pic après un import : vérifiez le fichier.", "App errors linked to your space. A spike after an import: check the file.")}
          table={dailyTable(current, [{ key: "errors", label: tr("Erreurs", "Errors") }])}
        >
          {total(current, "errors") ? (
            <DailyBars data={current} keys={[{ key: "errors", label: tr("Erreurs", "Errors"), color: "var(--series-8)" }]} />
          ) : (
            <EmptyChart>
              <StatusPill status="ok" label={tr("Aucune erreur sur la période", "No error in this period")} />
            </EmptyChart>
          )}
        </ChartCard>
        <ChartCard title={tr("Tâches de calcul", "Compute jobs")} why={tr("Une tâche en échec ne se relance pas seule.", "A failed job does not retry on its own.")}>
          {jobs.length ? <ShareBar label={tr("Tâches", "Jobs")} parts={jobs} /> : <EmptyChart>{tr("Aucune tâche sur la période.", "No job in this period.")}</EmptyChart>}
        </ChartCard>
      </div>

      <DataTable
        caption={tr("Dernières erreurs", "Latest errors")}
        rows={bundle.errors}
        rowKey={(row, index) => `${row.at}-${index}`}
        empty={tr("Aucune erreur signalée.", "No errors reported.")}
        columns={[
          { key: "at", label: tr("Quand", "When"), render: (r) => fmt.date(r.at) },
          { key: "level", label: tr("Niveau", "Level"), render: (r) => <StatusPill status={r.level === "warn" ? "warning" : "critical"} label={r.level} /> },
          { key: "code", label: "Code", render: (r) => <code className="text-xs">{r.code}</code> },
          { key: "msg", label: "Message", render: (r) => r.message },
        ]}
      />
    </div>
  );
}
