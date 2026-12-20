"use client";

import { ChartCard, DailyBars, DailyLines, EmptyChart, Kpi, KpiStrip, RetentionGrid, ShareBar, dailyTable } from "@/components/monitoring/charts";
import { fmt } from "@/components/monitoring/ui";
import { delta, share, splitPeriod, stickiness, total } from "@/lib/monitoring/dashboard";
import { tr } from "@/lib/i18n";
import { vsLabel } from "@/components/monitoring/org/overview";
import type { PlatformBundle } from "./data";

/** Croissance : inscriptions, actifs, adhérence, activation, rétention par cohorte. */
export function PlatformGrowth({ bundle }: { bundle: PlatformBundle }) {
  const d = bundle.dashboard;
  const g = d.growth;
  const { current, previous } = splitPeriod(d.series, d.days);
  const signups = total(current, "signups");
  const activation = share(g.activated_period, g.signups_period);
  const stick = stickiness(g.avg_dau_30d, g.mau);
  const plans = Object.entries(g.by_plan ?? {}).map(([plan, value]) => ({ label: plan, value: Number(value) }));

  return (
    <div className="space-y-6">
      <KpiStrip label={tr("Chiffres clés de croissance", "Growth key figures")}>
        <Kpi
          label={tr("Inscriptions", "Sign-ups")}
          value={fmt.n(signups)}
          delta={delta(signups, total(previous, "signups"))}
          periodLabel={vsLabel(d.days)}
          spark={current.map((day) => day.signups)}
          hint={tr(`${fmt.n(g.users)} comptes au total`, `${fmt.n(g.users)} accounts in total`)}
        />
        <Kpi
          label={tr("Actifs : jour · semaine · mois", "Active: day · week · month")}
          value={`${fmt.n(g.dau)} · ${fmt.n(g.wau)} · ${fmt.n(g.mau)}`}
          hint={tr("Personnes ayant ouvert l'application.", "People who opened the app.")}
        />
        <Kpi
          label={tr("Adhérence (actifs/jour ÷ actifs/mois)", "Stickiness (daily ÷ monthly active)")}
          value={stick == null ? "—" : `${fmt.n(stick)} %`}
          hint={tr("Au-dessus de 20 % : un outil de travail quotidien.", "Above 20%: a daily work tool.")}
        />
        <Kpi
          label={tr("Activation des nouveaux comptes", "New-account activation")}
          value={activation == null ? "—" : `${fmt.n(activation)} %`}
          hint={tr(
            `${fmt.n(g.activated_period)} sur ${fmt.n(g.signups_period)} : projet cloud créé ou équipe rejointe en 7 jours`,
            `${fmt.n(g.activated_period)} of ${fmt.n(g.signups_period)}: cloud project or team joined within 7 days`,
          )}
          status={activation == null ? undefined : activation < 20 ? "warning" : "ok"}
        />
      </KpiStrip>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Inscriptions et nouvelles équipes", "Sign-ups and new teams")}
          why={tr("Les équipes sont la cible : une inscription seule n'est pas un usage.", "Teams are the goal: a sign-up alone is not usage.")}
          table={dailyTable(current, [
            { key: "signups", label: tr("Inscriptions", "Sign-ups") },
            { key: "new_teams", label: tr("Équipes", "Teams") },
          ])}
        >
          <DailyBars
            data={current}
            stacked={false}
            keys={[
              { key: "signups", label: tr("Inscriptions", "Sign-ups") },
              { key: "new_teams", label: tr("Nouvelles équipes", "New teams") },
            ]}
          />
        </ChartCard>
        <ChartCard
          title={tr("Personnes actives par jour", "People active per day")}
          why={tr("Un jour actif = l'application ouverte au moins une fois.", "An active day = the app opened at least once.")}
          table={dailyTable(current, [{ key: "active_users", label: tr("Actifs", "Active") }])}
        >
          <DailyLines data={current} keys={[{ key: "active_users", label: tr("Actifs", "Active") }]} />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <ChartCard
          title={tr("Rétention par cohorte hebdomadaire", "Weekly cohort retention")}
          why={tr(
            "Part des comptes d'une semaine d'inscription revenus 1, 2, 3, 4 semaines plus tard. Une courbe qui se stabilise = des utilisateurs qui restent.",
            "Share of a sign-up week's accounts that came back 1, 2, 3, 4 weeks later. A curve that levels off = users who stay.",
          )}
        >
          {g.cohorts.length ? <RetentionGrid cohorts={g.cohorts} /> : <EmptyChart>{tr("Pas encore de cohorte.", "No cohort yet.")}</EmptyChart>}
        </ChartCard>
        <ChartCard title={tr("Équipes par offre", "Teams by plan")} why={tr(`${fmt.n(g.teams)} organisations d'équipe.`, `${fmt.n(g.teams)} team organisations.`)}>
          {plans.length ? <ShareBar label={tr("Offres", "Plans")} parts={plans} /> : <EmptyChart>{tr("Aucune équipe.", "No team.")}</EmptyChart>}
        </ChartCard>
      </div>
    </div>
  );
}
