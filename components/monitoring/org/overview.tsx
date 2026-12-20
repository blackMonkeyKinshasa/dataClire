"use client";

import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { ChartCard, DailyBars, DailyLines, EmptyChart, Kpi, KpiStrip, ShareBar, dailyTable } from "@/components/monitoring/charts";
import { StatusPill, fmt, type Status } from "@/components/monitoring/ui";
import { delta, share, splitPeriod, total } from "@/lib/monitoring/dashboard";
import { tr } from "@/lib/i18n";
import type { OrgAlert, OrgBundle } from "./data";

const SOURCE_LABEL: Record<string, () => string> = {
  agent: () => tr("Agents de terrain", "Field agents"),
  member: () => tr("Membres", "Members"),
  public: () => tr("Lien public", "Public link"),
};

export function vsLabel(days: number) {
  return tr(`vs ${days} j précédents`, `vs previous ${days} d`);
}

/** Vue d'ensemble : la collecte avance-t-elle, et est-elle de bonne qualité ? */
export function OrgOverview({ bundle }: { bundle: OrgBundle }) {
  const { dashboard: d, alerts } = bundle;
  const { current, previous } = splitPeriod(d.series, d.days);
  const received = total(current, "submissions");
  const reviewNow = share(total(current, "review"), received);
  const reviewBefore = share(total(previous, "review"), total(previous, "submissions"));
  const daily = current.map((day) => ({ ...day, ok: day.submissions - day.review }));
  const sources = Object.entries(d.quality.by_source ?? {}).map(([key, value]) => ({ label: SOURCE_LABEL[key]?.() ?? key, value }));

  return (
    <div className="space-y-6">
      {alerts.length ? <Alerts alerts={alerts} /> : null}

      <KpiStrip label={tr("Chiffres clés de la collecte", "Collection key figures")}>
        <Kpi
          label={tr("Fiches reçues", "Submissions received")}
          value={fmt.n(received)}
          delta={delta(received, total(previous, "submissions"))}
          periodLabel={vsLabel(d.days)}
          spark={current.map((day) => day.submissions)}
        />
        <Kpi
          label={tr("Fiches à vérifier", "Flagged submissions")}
          value={reviewNow == null ? "—" : `${fmt.n(reviewNow)} %`}
          hint={tr(`${fmt.n(d.quality.review)} fiche(s) signalée(s) par les contrôles`, `${fmt.n(d.quality.review)} flagged by checks`)}
          delta={reviewNow != null && reviewBefore != null ? delta(reviewNow, reviewBefore) : undefined}
          goodWhen="down"
          periodLabel={vsLabel(d.days)}
        />
        <Kpi
          label={tr("Corrections en cours", "Corrections in progress")}
          value={fmt.n(d.quality.open_queries + d.quality.answered_queries)}
          hint={tr(
            `${fmt.n(d.quality.open_queries)} chez l'agent · ${fmt.n(d.quality.answered_queries)} à valider`,
            `${fmt.n(d.quality.open_queries)} with the agent · ${fmt.n(d.quality.answered_queries)} to accept`,
          )}
          status={d.quality.answered_queries > 0 ? "info" : undefined}
        />
        <Kpi
          label={tr("Durée médiane d'un entretien", "Median interview length")}
          value={d.quality.median_minutes == null ? "—" : `${fmt.n(d.quality.median_minutes)} min`}
          hint={tr(`sur ${fmt.n(d.quality.timed)} fiche(s) chronométrée(s)`, `from ${fmt.n(d.quality.timed)} timed submission(s)`)}
        />
      </KpiStrip>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr("Fiches reçues par jour", "Submissions per day")}
          why={tr("Le rythme tient-il le calendrier ? Un creux signale un agent bloqué ou un réseau coupé.", "Is the pace on schedule? A dip points to a stuck agent or no network.")}
          table={dailyTable(daily, [
            { key: "submissions", label: tr("Reçues", "Received") },
            { key: "review", label: tr("À vérifier", "Flagged") },
          ])}
        >
          {received ? (
            <DailyBars
              data={daily}
              keys={[
                { key: "ok", label: tr("Sans problème", "No issue") },
                { key: "review", label: tr("À vérifier", "Flagged"), color: "var(--series-2)" },
              ]}
            />
          ) : (
            <EmptyChart>{tr("Aucune fiche reçue sur la période.", "No submission received in this period.")}</EmptyChart>
          )}
        </ChartCard>

        <ChartCard
          title={tr("Demandes de correction", "Correction requests")}
          why={tr("Les validations doivent suivre les signalements, sinon la file s'allonge.", "Acceptances should keep up with requests, or the queue grows.")}
          table={dailyTable(current, [
            { key: "queries_opened", label: tr("Ouvertes", "Opened") },
            { key: "queries_resolved", label: tr("Validées", "Accepted") },
          ])}
        >
          {total(current, "queries_opened") + total(current, "queries_resolved") ? (
            <DailyLines
              data={current}
              keys={[
                { key: "queries_opened", label: tr("Ouvertes", "Opened") },
                { key: "queries_resolved", label: tr("Validées", "Accepted") },
              ]}
            />
          ) : (
            <EmptyChart>{tr("Aucune demande de correction sur la période.", "No correction request in this period.")}</EmptyChart>
          )}
          {d.quality.resolution_hours != null ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {tr(`Délai médian entre la demande et la validation : ${fmt.n(d.quality.resolution_hours)} h.`, `Median time from request to acceptance: ${fmt.n(d.quality.resolution_hours)} h.`)}
            </p>
          ) : null}
        </ChartCard>
      </div>

      <SurveyTable bundle={bundle} />

      {sources.length > 1 || d.quality.not_imported > 0 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {sources.length > 1 ? (
            <ChartCard title={tr("D'où viennent les fiches", "Where submissions come from")} why={tr("Un lien public plafonne le nombre de réponses : surveillez-le.", "A public link caps the number of answers: keep an eye on it.")}>
              <ShareBar parts={sources} label={tr("Sources", "Sources")} />
            </ChartCard>
          ) : null}
          {d.quality.not_imported > 0 ? (
            <ChartCard title={tr("Fiches pas encore importées", "Submissions not yet imported")} why={tr("Elles ne sont pas dans le jeu de données analysé.", "They are not in the dataset being analysed.")}>
              <p className="text-2xl font-semibold tabular-nums">{fmt.n(d.quality.not_imported)}</p>
              <Link href="/app/collect" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-400">
                {tr("Ouvrir la collecte pour importer", "Open collection to import")}
              </Link>
            </ChartCard>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Alerts({ alerts }: { alerts: OrgAlert[] }) {
  return (
    <section aria-label={tr("Alertes", "Alerts")} className="divide-y divide-border rounded-xl border border-amber-500/40 bg-amber-500/5">
      {alerts.map((alert, index) => (
        <p key={`${alert.code}-${index}`} className="flex items-start gap-3 px-4 py-2.5 text-sm">
          <StatusPill status={(alert.severity === "critical" ? "critical" : alert.severity === "info" ? "info" : "warning") as Status} />
          <span>{alert.message}</span>
        </p>
      ))}
    </section>
  );
}

function SurveyTable({ bundle }: { bundle: OrgBundle }) {
  const surveys = bundle.dashboard.surveys;
  return (
    <ChartCard
      title={tr("Avancement par enquête", "Progress by survey")}
      why={tr("Une ligne par questionnaire publié : volume, qualité, durée, équipe.", "One row per published questionnaire: volume, quality, length, team.")}
    >
      {surveys.length === 0 ? (
        <EmptyChart>
          <span>
            {tr("Aucune enquête publiée pour l'instant.", "No published survey yet.")}{" "}
            <Link href="/app/collect" className="font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-400">
              {tr("Créer une enquête", "Create a survey")}
            </Link>
          </span>
        </EmptyChart>
      ) : (
        <div className="-mx-4 overflow-x-auto" tabIndex={0} role="region" aria-label={tr("Avancement par enquête", "Progress by survey")}>
          <table className="w-full min-w-[46rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="px-4 py-2 font-semibold">{tr("Enquête", "Survey")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Période", "Period")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Total</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("À vérifier", "Flagged")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Durée médiane", "Median length")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Agents", "Agents")}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{tr("Corrections", "Corrections")}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{tr("Dernière fiche", "Last submission")}</th>
              </tr>
            </thead>
            <tbody>
              {surveys.map((survey) => {
                const flagged = share(survey.review, survey.submissions);
                const cap = survey.public && survey.public_max ? survey.submissions / survey.public_max : null;
                return (
                  <tr key={survey.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5">
                      <span className="font-semibold">{survey.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {survey.project} · {survey.status === "open" ? tr("ouverte", "open") : tr("fermée", "closed")}
                        {cap != null ? tr(` · lien public ${Math.round(cap * 100)} % du plafond`, ` · public link ${Math.round(cap * 100)}% of cap`) : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(survey.submissions_period)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(survey.submissions)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {flagged == null ? "—" : `${fmt.n(flagged)} %`}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{survey.median_minutes == null ? "—" : `${fmt.n(survey.median_minutes)} min`}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(survey.agents)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmt.n(survey.open_queries)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">{fmt.date(survey.last_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Link href="/app/collect" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-cyan-700 hover:underline dark:text-cyan-400">
        <ClipboardList className="size-4" aria-hidden />
        {tr("Gérer les enquêtes et les fiches", "Manage surveys and submissions")}
      </Link>
    </ChartCard>
  );
}
