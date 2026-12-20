"use client";

import { ChartCard, DailyBars, DailyLines, EmptyChart, Kpi, KpiStrip, dailyTable } from "@/components/monitoring/charts";
import { DataTable, StatusPill, fmt, type Status } from "@/components/monitoring/ui";
import { delta, errorBudget, share, splitPeriod, total } from "@/lib/monitoring/dashboard";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { vsLabel } from "@/components/monitoring/org/overview";
import type { PlatformBundle } from "./data";

/**
 * Santé : les quatre signaux d'or (Google SRE) — trafic, erreurs, latence, saturation —
 * et la disponibilité de chaque composant face à l'objectif, avec le budget d'erreur.
 */
export function PlatformHealth({ bundle }: { bundle: PlatformBundle }) {
  const d = bundle.dashboard;
  const { current, previous } = splitPeriod(d.series, d.days);
  const traffic = total(current, "submissions") + total(current, "jobs");
  const trafficBefore = total(previous, "submissions") + total(previous, "jobs");
  const errors = total(current, "errors");
  const failRate = share(total(current, "jobs_failed"), total(current, "jobs"));
  const p95 = current.map((day) => day.job_p95_seconds).filter((value): value is number => value != null);
  const worstP95 = p95.length ? Math.max(...p95) : null;
  const sat = d.saturation;

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Signaux d'or", "Golden signals")}>
        <Kpi
          label={tr("Trafic : fiches et tâches", "Traffic: submissions and jobs")}
          value={fmt.n(traffic)}
          delta={delta(traffic, trafficBefore)}
          goodWhen="neutral"
          periodLabel={vsLabel(d.days)}
          spark={current.map((day) => day.submissions + day.jobs)}
        />
        <Kpi
          label={tr("Erreurs", "Errors")}
          value={fmt.n(errors)}
          delta={delta(errors, total(previous, "errors"))}
          goodWhen="down"
          periodLabel={vsLabel(d.days)}
          hint={failRate == null ? undefined : tr(`${fmt.n(failRate)} % des tâches en échec`, `${fmt.n(failRate)}% of jobs failed`)}
          status={errors ? "warning" : "ok"}
        />
        <Kpi
          label={tr("Latence des tâches (p95, pire jour)", "Job latency (p95, worst day)")}
          value={worstP95 == null ? "—" : `${fmt.n(worstP95)} s`}
          hint={tr("95 % des tâches finissent plus vite.", "95% of jobs finish faster.")}
        />
        <Kpi
          label={tr("Saturation : file d'attente", "Saturation: queue")}
          value={fmt.n(sat.queued)}
          hint={tr(
            `${fmt.n(sat.running)} en cours · ${fmt.n(sat.stalled)} bloquée(s) · plus ancienne ${sat.oldest_queued_seconds == null ? "—" : `${fmt.n(Math.round(sat.oldest_queued_seconds / 60))} min`}`,
            `${fmt.n(sat.running)} running · ${fmt.n(sat.stalled)} stalled · oldest ${sat.oldest_queued_seconds == null ? "—" : `${fmt.n(Math.round(sat.oldest_queued_seconds / 60))} min`}`,
          )}
          status={sat.stalled ? "critical" : (sat.oldest_queued_seconds ?? 0) > 600 ? "warning" : "ok"}
        />
      </KpiStrip>

      <Availability bundle={bundle} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Erreurs et avertissements par jour", "Errors and warnings per day")}
          why={tr("Un pic juste après une mise en production : revenir en arrière d'abord, chercher ensuite.", "A spike right after a release: roll back first, investigate after.")}
          table={dailyTable(current, [
            { key: "errors", label: tr("Erreurs", "Errors") },
            { key: "warnings", label: tr("Avertissements", "Warnings") },
          ])}
        >
          <DailyBars
            data={current}
            keys={[
              { key: "errors", label: tr("Erreurs", "Errors") },
              { key: "warnings", label: tr("Avertissements", "Warnings"), color: "var(--series-other)" },
            ]}
          />
        </ChartCard>
        <ChartCard
          title={tr("Latence des tâches de calcul (p95)", "Compute job latency (p95)")}
          why={tr("Le temps que les utilisateurs attendent un import ou une validation.", "How long users wait for an import or a validation.")}
          table={dailyTable(current, [{ key: "job_p95_seconds", label: "p95 (s)" }])}
        >
          {p95.length ? (
            <DailyLines data={current} keys={[{ key: "job_p95_seconds", label: tr("p95 (secondes)", "p95 (seconds)") }]} unit="s" />
          ) : (
            <EmptyChart>{tr("Aucune tâche terminée sur la période.", "No finished job in this period.")}</EmptyChart>
          )}
        </ChartCard>
        <ChartCard
          title={tr("Trafic par jour", "Traffic per day")}
          why={tr("Fiches reçues et tâches lancées : la charge réelle du service.", "Submissions received and jobs started: the real load.")}
          table={dailyTable(current, [
            { key: "submissions", label: tr("Fiches", "Submissions") },
            { key: "jobs", label: tr("Tâches", "Jobs") },
          ])}
        >
          <DailyLines
            data={current}
            keys={[
              { key: "submissions", label: tr("Fiches", "Submissions") },
              { key: "jobs", label: tr("Tâches", "Jobs") },
            ]}
          />
        </ChartCard>
        <ChartCard
          title={tr("Codes d'accès refusés", "Rejected access codes")}
          why={tr("Une montée brutale peut signaler un essai de devinette des codes.", "A sharp rise can signal code guessing.")}
          table={dailyTable(current, [{ key: "access_failures", label: tr("Refus", "Rejections") }])}
        >
          <DailyBars data={current} keys={[{ key: "access_failures", label: tr("Refus", "Rejections"), color: "var(--series-4)" }]} />
        </ChartCard>
      </div>

      <DataTable
        caption={tr("Erreurs groupées", "Grouped errors")}
        rows={bundle.errors}
        rowKey={(row) => `${row.source}-${row.code}`}
        empty={tr("Aucune erreur sur la période.", "No errors in this period.")}
        columns={[
          { key: "level", label: tr("Niveau", "Level"), render: (r) => <StatusPill status={r.level === "warn" ? "warning" : "critical"} label={r.level} /> },
          { key: "code", label: "Code", render: (r) => <><code className="text-xs">{r.code}</code><span className="block text-xs text-muted-foreground">{r.source}</span></> },
          { key: "n", label: tr("Nombre", "Count"), numeric: true, render: (r) => fmt.n(r.events) },
          { key: "orgs", label: tr("Organisations", "Organisations"), numeric: true, render: (r) => fmt.n(r.organizations) },
          { key: "users", label: tr("Personnes", "People"), numeric: true, render: (r) => fmt.n(r.users) },
          { key: "last", label: tr("Dernière", "Last"), render: (r) => fmt.date(r.last_at) },
          { key: "msg", label: tr("Exemple", "Sample"), render: (r) => r.sample_message },
        ]}
      />

      <DataTable
        caption={tr("Tâches de calcul par type", "Compute jobs by kind")}
        rows={bundle.jobs}
        rowKey={(row) => `${row.kind}-${row.status}`}
        empty={tr("Aucune tâche sur la période.", "No jobs in this period.")}
        columns={[
          { key: "kind", label: tr("Type", "Kind"), render: (r) => r.kind },
          { key: "status", label: tr("Statut", "Status"), render: (r) => r.status },
          { key: "n", label: tr("Nombre", "Count"), numeric: true, render: (r) => fmt.n(r.jobs) },
          { key: "avg", label: tr("Durée moyenne (s)", "Mean duration (s)"), numeric: true, render: (r) => fmt.n(r.avg_seconds) },
          { key: "p95", label: "p95 (s)", numeric: true, render: (r) => fmt.n(r.p95_seconds) },
        ]}
      />
    </div>
  );
}

const HEALTH_STATUS: Record<string, Status> = { ok: "ok", degraded: "degraded", down: "down" };

function Availability({ bundle }: { bundle: PlatformBundle }) {
  const d = bundle.dashboard;
  return (
    <ChartCard
      title={tr(`Disponibilité face à l'objectif de ${d.slo_target} %`, `Availability against the ${d.slo_target}% target`)}
      why={tr(
        "Budget d'erreur : la part d'indisponibilité encore permise sur la période. Épuisé, on gèle les nouveautés et on fiabilise.",
        "Error budget: the share of downtime still allowed in the period. Once spent, freeze features and fix reliability.",
      )}
    >
      {d.availability.length === 0 ? (
        <EmptyChart>{tr("Aucune sonde reçue. Planifiez /api/health toutes les 5 minutes.", "No probe yet. Schedule /api/health every 5 minutes.")}</EmptyChart>
      ) : (
        <ul className="divide-y divide-border">
          {d.availability.map((component) => {
            const budget = errorBudget(component.availability, d.slo_target);
            const left = budget == null ? null : Math.max(0, Math.min(1, budget));
            return (
              <li key={component.component} className="grid gap-2 py-3 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-4">
                <span>
                  <span className="font-semibold">{component.component}</span>
                  <span className="block text-xs"><StatusPill status={HEALTH_STATUS[component.last_status] ?? "info"} /></span>
                </span>
                <span>
                  <span className="flex items-baseline justify-between text-xs text-muted-foreground">
                    <span>{tr("Budget d'erreur restant", "Error budget left")}</span>
                    <span className="font-semibold text-foreground tabular-nums">{left == null ? "—" : left <= 0 ? tr("épuisé", "spent") : `${Math.round(left * 100)} %`}</span>
                  </span>
                  <span className="mt-1 block h-2 rounded-full bg-muted" aria-hidden>
                    <span
                      className={cn("block h-full rounded-full", left == null ? "" : left <= 0 ? "bg-rose-600 dark:bg-rose-400" : left < 0.25 ? "bg-amber-500" : "bg-[var(--series-1)]")}
                      style={{ width: `${(left ?? 0) * 100}%` }}
                    />
                  </span>
                </span>
                <span className="text-sm tabular-nums sm:text-right">
                  <span className="font-semibold">{component.availability == null ? "—" : `${fmt.n(component.availability)} %`}</span>
                  <span className="block text-xs text-muted-foreground">
                    {tr(`${fmt.n(component.checks)} contrôles`, `${fmt.n(component.checks)} checks`)}
                    {component.p95_latency_ms != null ? ` · p95 ${fmt.n(component.p95_latency_ms)} ms` : ""}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </ChartCard>
  );
}
