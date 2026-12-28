"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardList, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChartCard, DailyBars, DailyLines, EmptyChart, Kpi, KpiStrip, ShareBar, dailyTable } from "@/components/monitoring/charts";
import { StatusPill, fmt, type Status } from "@/components/monitoring/ui";
import { delta, share, splitPeriod, total } from "@/lib/monitoring/dashboard";
import { tr } from "@/lib/i18n";
import { alertKey, type useOrgAlerts } from "./closed-alerts";
import type { OrgBundle } from "./data";

const SOURCE_LABEL: Record<string, () => string> = {
  agent: () => tr("Agents de terrain", "Field agents"),
  member: () => tr("Membres", "Members"),
  public: () => tr("Lien public", "Public link"),
};

export function vsLabel(days: number) {
  return tr(`vs ${days} j précédents`, `vs previous ${days} d`);
}

/** Vue d'ensemble : la collecte avance-t-elle, et est-elle de bonne qualité ? */
export function OrgOverview({ bundle, alerts }: { bundle: OrgBundle; alerts: ReturnType<typeof useOrgAlerts> }) {
  const { dashboard: d } = bundle;
  const { current, previous } = splitPeriod(d.series, d.days);
  const received = total(current, "submissions");
  const reviewNow = share(total(current, "review"), received);
  const reviewBefore = share(total(previous, "review"), total(previous, "submissions"));
  const daily = current.map((day) => ({ ...day, ok: day.submissions - day.review }));
  const sources = Object.entries(d.quality.by_source ?? {}).map(([key, value]) => ({ label: SOURCE_LABEL[key]?.() ?? key, value }));

  return (
    <div className="space-y-6">
      <Alerts alerts={alerts} />

      <KpiStrip label={tr("Chiffres clés de la collecte", "Collection key figures")}>
        <Kpi
          label={tr("Fiches reçues", "Submissions received")}
          help={tr(
            "Nombre de questionnaires remplis arrivés pendant la période choisie en haut (7, 30… jours).\nLe pourcentage compare avec la période précédente de même durée ; la petite courbe montre chaque jour.",
            "Number of completed questionnaires that arrived during the period chosen above (7, 30… days).\nThe percentage compares with the previous period of the same length; the small line shows each day.",
          )}
          value={fmt.n(received)}
          delta={delta(received, total(previous, "submissions"))}
          periodLabel={vsLabel(d.days)}
          spark={current.map((day) => day.submissions)}
        />
        <Kpi
          label={tr("Fiches à vérifier", "Flagged submissions")}
          help={tr(
            "Part des fiches reçues où un contrôle automatique a repéré un doute, par exemple une valeur hors limites.\nPlus ce chiffre est bas, mieux c'est. « — » : aucune fiche sur la période.",
            "Share of the submissions received where an automatic check raised a doubt, such as an out-of-range value.\nThe lower, the better. “—”: no submission in the period.",
          )}
          value={reviewNow == null ? "—" : `${fmt.n(reviewNow)} %`}
          hint={tr(`${fmt.n(d.quality.review)} fiche(s) signalée(s) par les contrôles`, `${fmt.n(d.quality.review)} flagged by checks`)}
          delta={reviewNow != null && reviewBefore != null ? delta(reviewNow, reviewBefore) : undefined}
          goodWhen="down"
          periodLabel={vsLabel(d.days)}
        />
        <Kpi
          label={tr("Corrections en cours", "Corrections in progress")}
          help={tr(
            "Demandes de correction pas encore terminées.\n• Chez l'agent : l'enquêteur doit répondre.\n• À valider : il a répondu, c'est à vous d'accepter.",
            "Correction requests that are not finished.\n• With the agent: the enumerator has to answer.\n• To accept: they answered, it is your turn to accept.",
          )}
          value={fmt.n(d.quality.open_queries + d.quality.answered_queries)}
          hint={tr(
            `${fmt.n(d.quality.open_queries)} chez l'agent · ${fmt.n(d.quality.answered_queries)} à valider`,
            `${fmt.n(d.quality.open_queries)} with the agent · ${fmt.n(d.quality.answered_queries)} to accept`,
          )}
          status={d.quality.answered_queries > 0 ? "info" : undefined}
        />
        <Kpi
          label={tr("Durée médiane d'un entretien", "Median interview length")}
          help={tr(
            "La moitié des entretiens durent moins, l'autre moitié plus.\nUne durée très courte peut signaler des fiches remplies trop vite. « — » : aucune fiche chronométrée.",
            "Half of the interviews are shorter, the other half longer.\nA very short time may point to forms filled in too fast. “—”: no timed submission.",
          )}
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
              <SurveysToImport bundle={bundle} />
            </ChartCard>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Alertes, chacune avec sa croix ; fermées, elles restent accessibles par « Réafficher ». */
function Alerts({ alerts: { open, closedCount, close, reopen } }: { alerts: ReturnType<typeof useOrgAlerts> }) {
  const root = useRef<HTMLDivElement>(null);
  if (!open.length && !closedCount) return null;
  // Le bouton cliqué disparaît : le focus revient au bloc, pas au début de la page.
  const thenFocus = (action: () => void) => () => {
    action();
    root.current?.focus();
  };
  return (
    <div ref={root} tabIndex={-1} className="space-y-2 focus:outline-none">
      {open.length ? (
        <section aria-label={tr("Alertes", "Alerts")} className="divide-y divide-border rounded-xl border border-amber-500/40 bg-amber-500/5">
          {open.map((alert) => (
            <div key={`${alertKey(alert)}|${alert.message}`} className="flex items-center gap-3 py-1 pr-2 pl-4 text-sm">
              <StatusPill status={(alert.severity === "critical" ? "critical" : alert.severity === "info" ? "info" : "warning") as Status} />
              <span className="min-w-0 flex-1 py-1.5">{alert.message}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0"
                aria-label={tr(`Fermer l'alerte : ${alert.message}`, `Close the alert: ${alert.message}`)}
                tip={tr("Fermer cette alerte. Elle revient si le problème s'aggrave ou se reproduit.", "Close this alert. It comes back if the problem gets worse or happens again.")}
                onClick={thenFocus(() => close([alert]))}
              >
                <X aria-hidden />
              </Button>
            </div>
          ))}
        </section>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {closedCount ? (
          <Button type="button" size="sm" variant="ghost" onClick={thenFocus(reopen)}>
            <RotateCcw aria-hidden />
            {tr(`Réafficher les alertes fermées (${closedCount})`, `Show closed alerts again (${closedCount})`)}
          </Button>
        ) : null}
        {open.length > 1 ? (
          <Button type="button" size="sm" variant="ghost" onClick={thenFocus(() => close(open))}>
            <X aria-hidden />
            {tr("Tout fermer", "Close all")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Un lien par enquête, vers ses fiches reçues : le bon projet s'ouvre sans avoir à le choisir. */
function SurveysToImport({ bundle }: { bundle: OrgBundle }) {
  // La collecte s'ouvre à partir du rôle « chercheur ».
  if (!["owner", "admin", "researcher"].includes(bundle.dashboard.role))
    return <p className="mt-2 text-sm text-muted-foreground">{tr("Un chercheur ou un administrateur de l'espace peut les importer.", "A researcher or an administrator of the space can import them.")}</p>;
  const surveys = bundle.dashboard.surveys.filter((survey) => survey.submissions > 0);
  if (!surveys.length)
    return (
      <Link href="/app/collect" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-400">
        {tr("Ouvrir la collecte pour importer", "Open collection to import")}
      </Link>
    );
  return (
    <div className="mt-2">
      <p className="text-sm text-muted-foreground">{tr("Choisissez l'enquête à importer :", "Choose the survey to import:")}</p>
      <ul className="mt-1 max-h-72 divide-y divide-border overflow-y-auto">
        {surveys.map((survey) => (
          <li key={survey.id}>
            <Link href={`/app/collect/${survey.id}?vue=donnees`} className="group flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block font-semibold text-cyan-700 underline-offset-4 group-hover:underline dark:text-cyan-400">{survey.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {survey.project} · {tr(`${fmt.n(survey.submissions)} fiche(s) reçue(s)`, `${fmt.n(survey.submissions)} submission(s) received`)}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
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
