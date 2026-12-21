"use client";

import Link from "next/link";
import { Users } from "lucide-react";
import { ChartCard, DailyBars, EmptyChart, Kpi, KpiStrip, RankBars, dailyTable } from "@/components/monitoring/charts";
import { StatusPill, fmt } from "@/components/monitoring/ui";
import { AGENT_THRESHOLDS, agentFlags, daysSince, delta, share, splitPeriod, total, type AgentFlag } from "@/lib/monitoring/dashboard";
import { tr } from "@/lib/i18n";
import type { OrgBundle } from "./data";
import { vsLabel } from "./overview";

const FLAG_LABEL: Record<AgentFlag, () => string> = {
  too_short: () => tr("Entretiens trop courts", "Interviews too short"),
  review: () => tr("Beaucoup de fiches à vérifier", "Many flagged submissions"),
  silent: () => tr(`Rien depuis ${AGENT_THRESHOLDS.silentDays} j`, `Nothing for ${AGENT_THRESHOLDS.silentDays} d`),
  slow_answers: () => tr("Répond lentement aux corrections", "Slow to answer corrections"),
  open_queries: () => tr("Corrections en attente", "Corrections waiting"),
};

export function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Équipe de terrain : qui collecte, à quel rythme, avec quels signaux de qualité. */
export function OrgField({ bundle }: { bundle: OrgBundle }) {
  const d = bundle.dashboard;
  const agents = (d.agents ?? []).filter((agent) => !agent.revoked);
  const { current, previous } = splitPeriod(d.series, d.days);
  const active = agents.filter((agent) => agent.submissions > 0);
  const perDay = medianOf(active.map((agent) => agent.per_day ?? 0));
  const tooShort = total(agents, "too_short");
  const submissions = total(agents, "submissions");
  const answer = medianOf(agents.map((agent) => agent.answer_hours).filter((value): value is number => value != null));
  const flagged = agents.map((agent) => ({ agent, flags: agentFlags(agent) }));
  const avgActive = (rows: typeof current) => (rows.length ? Math.round((total(rows, "agents") / rows.length) * 10) / 10 : 0);

  if (!agents.length) {
    return (
      <EmptyChart>
        <span>
          {tr("Aucun agent de terrain dans les projets que vous voyez.", "No field agent in the projects you can see.")}{" "}
          <Link href="/app/collect" className="font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-400">
            {tr("Créer des agents", "Create agents")}
          </Link>
        </span>
      </EmptyChart>
    );
  }

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Chiffres clés du terrain", "Field key figures")}>
        <Kpi
          label={tr("Agents actifs sur la période", "Agents active in the period")}
          value={d.agents_total ? fmt.of(d.agents_total.active, d.agents_total.agents) : fmt.of(active.length, agents.length)}
          hint={tr(`${fmt.n(avgActive(current))} actifs par jour en moyenne`, `${fmt.n(avgActive(current))} active per day on average`)}
          delta={delta(avgActive(current), avgActive(previous))}
          periodLabel={vsLabel(d.days)}
          spark={current.map((day) => day.agents)}
        />
        <Kpi
          label={tr("Fiches par jour actif (médiane)", "Submissions per active day (median)")}
          value={perDay == null ? "—" : fmt.n(perDay)}
          hint={tr("Comparez à l'objectif fixé avant la collecte.", "Compare with the target set before fieldwork.")}
        />
        <Kpi
          label={tr("Entretiens trop courts", "Interviews too short")}
          value={fmt.n(tooShort)}
          hint={tr(
            `${share(tooShort, submissions) ?? 0} % des fiches · moins du tiers de la durée médiane`,
            `${share(tooShort, submissions) ?? 0}% of submissions · under a third of the median length`,
          )}
          status={tooShort && submissions && tooShort / submissions > AGENT_THRESHOLDS.tooShortShare ? "warning" : undefined}
        />
        <Kpi
          label={tr("Délai de réponse aux corrections", "Time to answer corrections")}
          value={answer == null ? "—" : `${fmt.n(answer)} h`}
          hint={tr("Médiane par agent, de la demande à la réponse.", "Median per agent, from request to answer.")}
          status={answer != null && answer > AGENT_THRESHOLDS.answerHours ? "warning" : undefined}
        />
      </KpiStrip>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Agents actifs par jour", "Active agents per day")}
          why={tr("Combien de personnes ont envoyé au moins une fiche chaque jour.", "How many people sent at least one submission each day.")}
          table={dailyTable(current, [{ key: "agents", label: tr("Agents", "Agents") }])}
        >
          <DailyBars data={current} keys={[{ key: "agents", label: tr("Agents actifs", "Active agents") }]} />
        </ChartCard>
        <ChartCard
          title={tr("Fiches par jour actif", "Submissions per active day")}
          why={tr("Productivité comparable entre agents, quel que soit le nombre de jours travaillés.", "Productivity comparable across agents, whatever the days worked.")}
        >
          {active.length ? (
            <RankBars
              rows={[...active]
                .sort((a, b) => (b.per_day ?? 0) - (a.per_day ?? 0))
                .slice(0, 12)
                .map((agent) => ({ label: agent.name, value: agent.per_day, note: tr(`${agent.active_days} j`, `${agent.active_days} d`) }))}
            />
          ) : (
            <EmptyChart>{tr("Aucune fiche sur la période.", "No submission in this period.")}</EmptyChart>
          )}
        </ChartCard>
      </div>

      <ChartCard
        title={tr("Suivi par agent", "Per-agent follow-up")}
        why={tr(
          "Les signaux disent où regarder, pas qui sanctionner : un entretien court peut être légitime. Seuils indicatifs, à ajuster après l'enquête pilote.",
          "Signals say where to look, not whom to blame: a short interview can be legitimate. Indicative thresholds, to adjust after the pilot.",
        )}
      >
        <div className="-mx-4 overflow-x-auto" tabIndex={0} role="region" aria-label={tr("Suivi par agent", "Per-agent follow-up")}>
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="px-4 py-2 font-semibold">{tr("Agent", "Agent")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Fiches", "Submissions")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Jours actifs", "Active days")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Durée médiane", "Median length")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Trop courts", "Too short")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("À vérifier", "Flagged")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{tr("Vu", "Seen")}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{tr("Signaux", "Signals")}</th>
              </tr>
            </thead>
            <tbody>
              {flagged.map(({ agent, flags }) => {
                const seen = daysSince(agent.last_submission_at ?? agent.last_seen_at);
                return (
                  <tr key={agent.id} className="border-b border-border align-top last:border-0">
                    <td className="px-4 py-2.5">
                      <span className="font-semibold">{agent.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {agent.role === "supervisor" ? tr("Superviseur", "Supervisor") : tr("Enquêteur", "Enumerator")} · {agent.project}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(agent.submissions)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(agent.active_days)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{agent.median_minutes == null ? "—" : `${fmt.n(agent.median_minutes)} min`}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(agent.too_short)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(agent.review)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                      {seen == null ? tr("jamais", "never") : seen === 0 ? tr("aujourd'hui", "today") : tr(`il y a ${seen} j`, `${seen} d ago`)}
                    </td>
                    <td className="px-4 py-2.5">
                      {flags.length ? (
                        <ul className="space-y-0.5 text-xs">
                          {flags.map((flag) => (
                            <li key={flag}><StatusPill status="warning" label={FLAG_LABEL[flag]()} /></li>
                          ))}
                        </ul>
                      ) : (
                        <StatusPill status="ok" label={tr("RAS", "All clear")} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Link href="/app/collect" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-cyan-700 hover:underline dark:text-cyan-400">
          <Users className="size-4" aria-hidden />
          {tr("Gérer les agents, leurs codes et les corrections", "Manage agents, their codes and corrections")}
        </Link>
      </ChartCard>
    </div>
  );
}
