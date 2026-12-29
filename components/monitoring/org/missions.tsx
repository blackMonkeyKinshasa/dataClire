"use client";

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Ban, Camera, CheckCircle2, FileDown, FileText, Lock, MapPin, MessageSquareWarning, Plus, Printer, RotateCcw, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Kpi, KpiStrip } from "@/components/monitoring/charts";
import { StatusPill } from "@/components/monitoring/ui";
import { categoryLabel, parseAmount } from "@/lib/budget/budget";
import { budgetError, type ProjectBudget } from "@/lib/budget/client";
import {
  ADVANCE_METHODS,
  advanceMethodLabel,
  missionExpenseStatusLabel,
  missionExpenseStatusTone,
  missionOverdue,
  missionsSummary,
  missionTotals,
  type AdvanceMethod,
} from "@/lib/budget/missions";
import {
  addAdvance,
  addMission,
  closeMission,
  deleteAdvance,
  deleteMission,
  loadMissions,
  reopenMission,
  reviewMissionExpense,
  copyMissionReceipt,
  missionReceiptUrl,
  reviewMissionReport,
  type Mission,
  type MissionExpense,
} from "@/lib/budget/missions-client";
import { formatDate } from "@/lib/budget/finance";
import {
  MISSION_REPORT_FIELDS,
  missionReportFieldLabel,
  missionReportKindLabel,
  missionReportModel,
  missionReportStatusLabel,
  missionReportStatusTone,
  type MissionReport,
} from "@/lib/budget/mission-report";
import { reportDocx } from "@/lib/engine/report-export";
import { printReportHtml, reportPrintHtml } from "@/lib/engine/report-print";
import { downloadBlob } from "@/lib/utils";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const selectClass = "h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";

/**
 * Missions de terrain (ADR 0023) : l'organisation confie une mission et une enveloppe à
 * un superviseur, lui remet des avances, examine les dépenses qu'il déclare sur son
 * téléphone (acceptées = dépenses payées du projet), puis solde la mission.
 */
export function MissionsPanel({
  orgId,
  orgName,
  projectId,
  projectName,
  currency,
  data,
  money,
  today,
  onChanged,
}: {
  orgId: string;
  orgName: string;
  projectId: string;
  projectName: string;
  currency: string;
  data: ProjectBudget;
  money: (value: number) => string;
  today: string;
  /** Le budget du projet change quand une dépense est acceptée. */
  onChanged: () => Promise<void>;
}) {
  const [missions, setMissions] = useState<Mission[] | null | undefined>(undefined);

  const reload = useCallback(async () => {
    try {
      setMissions(await loadMissions(projectId));
    } catch (error) {
      toast.error(budgetError(error as { message?: string; code?: string }));
      setMissions((current) => current ?? []);
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  const supervisors = data.agents.filter((agent) => agent.role === "supervisor");
  const reportsCount = (missions ?? []).reduce((total, mission) => total + mission.reports.length, 0);
  const reportsToReview = (missions ?? []).reduce((total, mission) => total + mission.reports.filter((report) => report.status === "submitted").length, 0);
  const summary = useMemo(() => (missions ? missionsSummary(missions, today) : null), [missions, today]);

  if (missions === undefined) return <p className="text-sm text-muted-foreground">{tr("Chargement…", "Loading…")}</p>;
  if (missions === null)
    return (
      <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        {tr("Les missions de terrain ne sont pas encore disponibles sur ce serveur.", "Field missions are not available on this server yet.")}
      </p>
    );

  const afterChange = async (budgetChanged = false) => {
    await reload();
    if (budgetChanged) await onChanged();
  };

  return (
    <div className="space-y-6" data-testid="missions-panel">
      {summary && (
        <KpiStrip label={tr("Missions de terrain", "Field missions")}>
          <Kpi
            label={tr("Missions ouvertes", "Open missions")}
            value={`${summary.open} / ${summary.count}`}
            hint={tr(`enveloppes : ${money(summary.budget)}`, `envelopes: ${money(summary.budget)}`)}
          />
          <Kpi
            label={tr("Avances remises", "Advances given")}
            value={money(summary.advanced)}
            hint={tr(`justifié : ${money(summary.accepted)}`, `justified: ${money(summary.accepted)}`)}
          />
          <Kpi
            label={tr("Chez les superviseurs", "Held by supervisors")}
            value={money(summary.outstanding)}
            status={summary.outstanding > 0 ? "warning" : "ok"}
            hint={tr("avances pas encore justifiées ni rendues", "advances not yet justified or returned")}
          />
          <Kpi
            label={tr("À examiner", "To review")}
            value={String(summary.pendingCount + reportsToReview)}
            status={summary.pendingCount + reportsToReview ? "warning" : "ok"}
            hint={[
              tr(
                `${summary.pendingCount} dépense(s), ${reportsToReview} rapport(s) sur ${reportsCount}`,
                `${summary.pendingCount} expense(s), ${reportsToReview} report(s) of ${reportsCount}`,
              ),
              summary.overdue ? tr(`${summary.overdue} mission(s) à solder`, `${summary.overdue} mission(s) to settle`) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        </KpiStrip>
      )}

      <MissionForm orgId={orgId} projectId={projectId} data={data} onAdded={() => afterChange()} />

      {missions.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-4">
          <EmptyState
            compact
            title={tr("Aucune mission pour l'instant", "No mission yet")}
            description={
              supervisors.length
                ? tr(
                    "Confiez une mission à un superviseur : il déclarera ses dépenses sur son téléphone.",
                    "Give a supervisor a mission: they will declare their expenses on their phone.",
                  )
                : tr("Créez d'abord un superviseur de terrain dans « Collecte terrain ».", "First create a field supervisor in “Field collection”.")
            }
          />
        </div>
      ) : (
        missions.map((mission) => (
          <MissionCard
            key={mission.id}
            orgId={orgId}
            exportInfo={{ orgName, projectName, currency }}
            projectId={projectId}
            mission={mission}
            data={data}
            money={money}
            today={today}
            onChanged={afterChange}
          />
        ))
      )}
    </div>
  );
}

function MissionForm({ orgId, projectId, data, onAdded }: { orgId: string; projectId: string; data: ProjectBudget; onAdded: () => Promise<void> }) {
  const id = useId();
  const supervisors = data.agents.filter((agent) => agent.role === "supervisor");
  const [agent, setAgent] = useState("");
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [survey, setSurvey] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [budget, setBudget] = useState("");
  const [line, setLine] = useState("");
  const [source, setSource] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = parseAmount(budget);
    if (!agent || !title.trim() || !startsOn || !endsOn || amount == null || amount <= 0)
      return toast.error(tr("Renseignez le superviseur, l'intitulé, les dates et l'enveloppe.", "Fill in the supervisor, title, dates and envelope."));
    if (endsOn < startsOn) return toast.error(tr("La fin doit suivre le début.", "The end must follow the start."));
    setPending(true);
    const { error } = await addMission(orgId, projectId, {
      agent_id: agent,
      survey_id: survey || null,
      title: title.trim(),
      place: place.trim(),
      starts_on: startsOn,
      ends_on: endsOn,
      budget: amount,
      line_id: line || null,
      funding_id: source || null,
    });
    setPending(false);
    if (error) return toast.error(budgetError(error));
    setTitle("");
    setPlace("");
    setBudget("");
    toast.success(tr("Mission créée : le superviseur la voit sur son téléphone.", "Mission created: the supervisor sees it on their phone."));
    await onAdded();
  }

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 id={`${id}-title`} className="text-base font-semibold">
        {tr("Confier une mission à un superviseur", "Give a supervisor a mission")}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label htmlFor={`${id}-agent`}>{tr("Superviseur", "Supervisor")}</Label>
          <select id={`${id}-agent`} className={selectClass} value={agent} onChange={(event) => setAgent(event.target.value)}>
            <option value="">{tr("Choisir…", "Choose…")}</option>
            {supervisors.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.pseudonym ? ` (${item.pseudonym})` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-name`}>{tr("Intitulé de la mission (affectation)", "Mission title (assignment)")}</Label>
          <Input
            id={`${id}-name`}
            maxLength={160}
            placeholder={tr("Ex. Supervision Mbandaka, vague 1", "E.g. Mbandaka supervision, wave 1")}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor={`${id}-place`}>{tr("Lieu (facultatif)", "Place (optional)")}</Label>
          <Input id={`${id}-place`} maxLength={160} value={place} onChange={(event) => setPlace(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-start`}>{tr("Début", "Start")}</Label>
          <Input id={`${id}-start`} type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-end`}>{tr("Fin", "End")}</Label>
          <Input id={`${id}-end`} type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-budget`}>{tr("Enveloppe de la mission", "Mission envelope")}</Label>
          <Input id={`${id}-budget`} inputMode="decimal" value={budget} onChange={(event) => setBudget(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-survey`}>{tr("Enquête (facultatif)", "Survey (optional)")}</Label>
          <select id={`${id}-survey`} className={selectClass} value={survey} onChange={(event) => setSurvey(event.target.value)}>
            <option value="">{tr("Aucune", "None")}</option>
            {data.surveys.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-line`}>{tr("Ligne de budget imputée (facultatif)", "Budget line charged (optional)")}</Label>
          <select id={`${id}-line`} className={selectClass} value={line} onChange={(event) => setLine(event.target.value)}>
            <option value="">{tr("Aucune", "None")}</option>
            {data.lines.map((item) => (
              <option key={item.id} value={item.id}>
                {categoryLabel(item.category)} : {item.label}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <Label htmlFor={`${id}-source`}>{tr("Financé par (facultatif)", "Funded by (optional)")}</Label>
          <select id={`${id}-source`} className={selectClass} value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="">{tr("Aucune source", "No source")}</option>
            {data.sources.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {tr(
            "Les dépenses acceptées deviennent des dépenses payées du projet, sur cette ligne et cette source.",
            "Accepted expenses become paid project expenses, on this line and source.",
          )}
        </p>
        <Button type="submit" disabled={pending || !supervisors.length}>
          <Plus aria-hidden />
          {tr("Créer la mission", "Create mission")}
        </Button>
      </div>
    </form>
  );
}

function MissionCard({
  orgId,
  exportInfo,
  projectId,
  mission,
  data,
  money,
  today,
  onChanged,
}: {
  orgId: string;
  exportInfo: { orgName: string; projectName: string; currency: string };
  projectId: string;
  mission: Mission;
  data: ProjectBudget;
  money: (value: number) => string;
  today: string;
  onChanged: (budgetChanged?: boolean) => Promise<void>;
}) {
  const id = useId();
  const [confirmDialog, confirm] = useConfirm();
  const totals = missionTotals(mission, mission.advances, mission.expenses);
  const agent = data.agents.find((item) => item.id === mission.agentId);
  const survey = data.surveys.find((item) => item.id === mission.surveyId);
  const line = data.lines.find((item) => item.id === mission.lineId);
  const source = data.sources.find((item) => item.id === mission.fundingId);
  const open = mission.status === "open";
  const overdue = missionOverdue(mission, today);
  const percent = Math.min(100, Math.round(totals.used * 100));

  async function remove() {
    const ok = await confirm({
      title: tr("Supprimer cette mission ?", "Delete this mission?"),
      body: tr(
        "Ses avances et dépenses déclarées sont supprimées. La suppression est journalisée.",
        "Its advances and declared expenses are deleted. The deletion is logged.",
      ),
      confirmLabel: tr("Supprimer", "Delete"),
      destructive: true,
    });
    if (!ok) return;
    const { error } = await deleteMission(mission.id);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Mission supprimée.", "Mission deleted."));
    await onChanged();
  }

  async function removeAdvance(advanceId: string) {
    const ok = await confirm({
      title: tr("Annuler cette avance ?", "Cancel this advance?"),
      body: tr("L'annulation est journalisée.", "The cancellation is logged."),
      confirmLabel: tr("Annuler l'avance", "Cancel advance"),
      destructive: true,
    });
    if (!ok) return;
    const { error } = await deleteAdvance(advanceId);
    if (error) return toast.error(budgetError(error));
    await onChanged();
  }

  async function reopen() {
    const { error } = await reopenMission(mission.id);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Mission rouverte.", "Mission reopened."));
    await onChanged();
  }

  return (
    <article aria-labelledby={`${id}-title`} className="space-y-4 rounded-xl border border-border bg-card p-4" data-testid="mission">
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-cyan-500/12 text-cyan-700 dark:text-cyan-300" aria-hidden>
          <Wallet className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-title`} className="flex flex-wrap items-center gap-2 text-base font-semibold">
            {mission.title}
            {open ? (
              overdue ? (
                <StatusPill status="warning" label={tr("Terminée, à solder", "Finished, to settle")} />
              ) : (
                <StatusPill status="ok" label={tr("En cours", "Ongoing")} />
              )
            ) : (
              <StatusPill status="info" label={tr("Clôturée", "Closed")} />
            )}
          </h3>
          <p className="text-sm text-muted-foreground">
            {agent ? `${agent.name}${agent.pseudonym ? ` (${agent.pseudonym})` : ""}` : tr("Superviseur retiré", "Supervisor removed")} ·{" "}
            {formatDate(mission.startsOn)} → {formatDate(mission.endsOn)}
            {mission.place ? (
              <>
                {" · "}
                <MapPin className="inline size-3.5" aria-hidden /> {mission.place}
              </>
            ) : null}
            {survey ? ` · ${survey.title}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {line ? tr(`Ligne : ${line.label}`, `Line: ${line.label}`) : tr("Aucune ligne de budget", "No budget line")}
            {source ? ` · ${source.name}` : ""}
          </p>
        </div>
        {open ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void remove()}
            aria-label={tr(`Supprimer la mission ${mission.title}`, `Delete mission ${mission.title}`)}
          >
            <Trash2 aria-hidden />
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => void reopen()}>
            <RotateCcw aria-hidden />
            {tr("Rouvrir", "Reopen")}
          </Button>
        )}
      </header>

      <dl className="grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6" aria-label={tr("Totaux de la mission", "Mission totals")}>
        {(
          [
            [tr("Enveloppe", "Envelope"), money(totals.budget)],
            [tr("Avancé", "Advanced"), money(totals.advanced)],
            [tr("Accepté", "Accepted"), money(totals.accepted)],
            [tr("À examiner", "To review"), money(totals.pending)],
            [tr("Rendu", "Returned"), money(totals.returned)],
            [
              totals.balance >= 0 ? tr("Solde chez le superviseur", "Held by supervisor") : tr("À rembourser au superviseur", "To repay the supervisor"),
              money(Math.abs(totals.balance)),
            ],
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-background/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1">
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="img"
          aria-label={tr(`${percent} % de l'enveloppe justifiés`, `${percent}% of the envelope justified`)}
        >
          <div className={cn("h-full rounded-full", totals.overBudget ? "bg-rose-500" : "bg-cyan-600")} style={{ width: `${percent}%` }} />
        </div>
        <p className="text-xs text-muted-foreground">
          {tr(`${percent} % de l'enveloppe justifiés`, `${percent}% of the envelope justified`)}
          {totals.overBudget ? tr(" · dépenses au-delà de l'enveloppe", " · expenses beyond the envelope") : ""}
          {totals.overAdvanced ? tr(" · avances supérieures à l'enveloppe", " · advances above the envelope") : ""}
        </p>
      </div>

      <section aria-labelledby={`${id}-adv`} className="space-y-2">
        <h4 id={`${id}-adv`} className="text-sm font-semibold">
          {tr("Avances remises", "Advances given")}
        </h4>
        {mission.advances.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr("Aucune avance remise.", "No advance given.")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {mission.advances.map((advance) => (
              <li key={advance.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="tabular-nums font-semibold">{money(advance.amount)}</span>
                <span className="text-muted-foreground">
                  {formatDate(advance.givenOn)} · {advanceMethodLabel(advance.method)}
                  {advance.reference ? ` · ${advance.reference}` : ""}
                </span>
                {open && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    onClick={() => void removeAdvance(advance.id)}
                    aria-label={tr("Annuler l'avance", "Cancel advance")}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {open && <AdvanceForm orgId={orgId} projectId={projectId} missionId={mission.id} onAdded={() => onChanged()} />}
      </section>

      <section aria-labelledby={`${id}-exp`} className="space-y-2">
        <h4 id={`${id}-exp`} className="text-sm font-semibold">
          {tr("Dépenses déclarées sur le téléphone", "Expenses declared on the phone")}
        </h4>
        {mission.expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr("Aucune dépense déclarée.", "No expense declared.")}</p>
        ) : (
          <ul className="space-y-2">
            {mission.expenses.map((expense) => (
              <ExpenseRow
                key={expense.id}
                orgId={orgId}
                projectId={projectId}
                expense={expense}
                money={money}
                canReview={open}
                onReviewed={() => onChanged(true)}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${id}-rep`} className="space-y-2">
        <h4 id={`${id}-rep`} className="text-sm font-semibold">
          {tr("Rapports du superviseur", "Supervisor's reports")}
        </h4>
        {mission.reports.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {tr("Aucun rapport : le superviseur le rédige depuis son téléphone.", "No report yet: the supervisor writes it on their phone.")}
          </p>
        ) : (
          <ul className="space-y-2">
            {mission.reports.map((report) => (
              <ReportRow
                key={report.id}
                report={report}
                onReviewed={() => onChanged()}
                exportModel={() =>
                  missionReportModel({
                    ...exportInfo,
                    supervisor: agent ? `${agent.name}${agent.pseudonym ? ` (${agent.pseudonym})` : ""}` : tr("Superviseur", "Supervisor"),
                    surveyTitle: survey?.title ?? null,
                    mission,
                    advances: mission.advances,
                    expenses: mission.expenses,
                    report,
                  })
                }
              />
            ))}
          </ul>
        )}
      </section>

      {open ? (
        <CloseForm key={totals.balance} mission={mission} balance={totals.balance} pending={totals.pending} money={money} onClosed={() => onChanged()} />
      ) : (
        <p className="flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-sm">
          <Lock className="size-4 text-muted-foreground" aria-hidden />
          {tr(`Soldée : ${money(totals.returned)} rendu(s)`, `Settled: ${money(totals.returned)} returned`)}
          {mission.closingNote ? ` · ${mission.closingNote}` : ""}
          {totals.balance !== 0 ? (
            <Badge tone="amber">{tr(`Écart : ${money(totals.balance)}`, `Gap: ${money(totals.balance)}`)}</Badge>
          ) : (
            <Badge tone="emerald">{tr("Équilibrée", "Balanced")}</Badge>
          )}
        </p>
      )}
      {confirmDialog}
    </article>
  );
}

function ReportRow({
  report,
  exportModel,
  onReviewed,
}: {
  report: MissionReport;
  exportModel: () => ReturnType<typeof missionReportModel>;
  onReviewed: () => Promise<void>;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `rapport-mission-${report.kind}-${report.periodEnd}`;

  async function review(approve: boolean) {
    if (!approve && !note.trim())
      return toast.error(tr("Dites ce qu'il faut compléter : le superviseur le verra.", "Say what to complete: the supervisor will see it."));
    setBusy(true);
    const { error } = await reviewMissionReport(report.id, approve, note.trim());
    setBusy(false);
    if (error) return toast.error(budgetError(error));
    toast.success(approve ? tr("Rapport approuvé.", "Report approved.") : tr("Compléments demandés au superviseur.", "Changes requested from the supervisor."));
    await onReviewed();
  }

  function exportAs(format: "docx" | "pdf") {
    try {
      const model = exportModel();
      if (format === "pdf") printReportHtml(reportPrintHtml(model));
      else downloadBlob(`${base}.docx`, reportDocx(model));
    } catch {
      toast.error(tr("Génération du rapport impossible.", "Could not generate the report."));
    }
  }

  return (
    <li className="rounded-lg border border-border bg-background/60 text-sm" data-testid="mission-report">
      <details open={report.status === "submitted"}>
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
          <FileText className="size-4 text-cyan-700 dark:text-cyan-300" aria-hidden />
          <span className="font-semibold">{missionReportKindLabel(report.kind)}</span>
          <Badge tone={missionReportStatusTone(report.status)}>{missionReportStatusLabel(report.status)}</Badge>
          <span className="text-xs text-muted-foreground">
            {formatDate(report.periodStart)} → {formatDate(report.periodEnd)}
            {report.revision > 1 ? tr(` · version ${report.revision}`, ` · version ${report.revision}`) : ""}
          </span>
        </summary>
        <div className="space-y-3 border-t border-border px-3 py-3">
          {MISSION_REPORT_FIELDS.map((field) => (
            <div key={field}>
              <p className="text-xs font-semibold text-muted-foreground">{missionReportFieldLabel(field)}</p>
              <p className="whitespace-pre-line">{report[field] || tr("Rien à signaler.", "Nothing to report.")}</p>
            </div>
          ))}
          {report.note && (
            <p className="text-sm">
              <span className="font-semibold">{tr("Votre avis : ", "Your review: ")}</span>
              {report.note}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => exportAs("docx")}>
              <FileDown aria-hidden />
              {tr("Word", "Word")}
            </Button>
            <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => exportAs("pdf")}>
              <Printer aria-hidden />
              {tr("PDF / imprimer", "PDF / print")}
            </Button>
          </div>
          {report.status === "submitted" && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-48 flex-1">
                <Label htmlFor={`${id}-note`}>{tr("Avis ou compléments demandés", "Review or changes requested")}</Label>
                <Input id={`${id}-note`} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
              </div>
              <Button type="button" size="sm" className="min-h-10" disabled={busy} onClick={() => void review(true)}>
                <CheckCircle2 aria-hidden />
                {tr("Approuver", "Approve")}
              </Button>
              <Button type="button" variant="outline" size="sm" className="min-h-10" disabled={busy} onClick={() => void review(false)}>
                <MessageSquareWarning aria-hidden />
                {tr("Demander des compléments", "Request changes")}
              </Button>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}

function ExpenseRow({
  orgId,
  projectId,
  expense,
  money,
  canReview,
  onReviewed,
}: {
  orgId: string;
  projectId: string;
  expense: MissionExpense;
  money: (value: number) => string;
  canReview: boolean;
  onReviewed: () => Promise<void>;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function review(accept: boolean) {
    if (!accept && !note.trim())
      return toast.error(tr("Indiquez le motif du refus : le superviseur le verra.", "Give the reason for refusing: the supervisor will see it."));
    setBusy(true);
    const { error } = await reviewMissionExpense(expense.id, accept, note.trim());
    if (error) {
      setBusy(false);
      return toast.error(budgetError(error));
    }
    // La photo du reçu rejoint les pièces justificatives de la dépense du projet.
    const reference = `MIS-${expense.id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
    const copied = accept && expense.receiptPath ? await copyMissionReceipt(orgId, projectId, expense.id, expense.receiptPath, reference) : null;
    setBusy(false);
    if (copied === false)
      toast.warning(
        tr(
          "Dépense acceptée, mais la photo du reçu n'a pas pu être jointe à la dépense du projet : ajoutez-la depuis l'onglet Dépenses.",
          "Expense accepted, but the receipt photo could not be attached to the project expense: add it from the Expenses tab.",
        ),
      );
    else
      toast.success(
        accept
          ? copied
            ? tr("Dépense acceptée : ajoutée aux dépenses du projet, avec la photo du reçu.", "Expense accepted: added to project expenses, with the receipt photo.")
            : tr("Dépense acceptée : ajoutée aux dépenses du projet.", "Expense accepted: added to project expenses.")
          : tr("Dépense refusée.", "Expense refused."),
      );
    await onReviewed();
  }

  return (
    <li className="space-y-2 rounded-lg border border-border bg-background/60 p-3 text-sm" data-testid="mission-expense">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{expense.label}</span>
        <Badge tone={missionExpenseStatusTone(expense.status)}>{missionExpenseStatusLabel(expense.status)}</Badge>
        <span className="ml-auto font-semibold tabular-nums">{money(expense.amount)}</span>
      </p>
      <p className="text-xs text-muted-foreground">
        {formatDate(expense.spentOn)} · {categoryLabel(expense.category)}
        {expense.payee ? ` · ${expense.payee}` : ""}
        {expense.note ? ` · ${expense.note}` : ""}
      </p>
      {expense.receiptPath ? (
        <ReceiptPhoto path={expense.receiptPath} label={expense.label} />
      ) : (
        expense.status === "submitted" && (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <MessageSquareWarning className="size-4" aria-hidden />
            {tr("Sans photo du reçu", "No receipt photo")}
          </p>
        )
      )}
      {canReview && expense.status === "submitted" && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Label htmlFor={`${id}-note`}>{tr("Motif (obligatoire pour refuser)", "Reason (required to refuse)")}</Label>
            <Input id={`${id}-note`} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <Button
            type="button"
            size="sm"
            className="min-h-10"
            disabled={busy}
            onClick={() => void review(true)}
            aria-label={tr(`Accepter : ${expense.label}`, `Accept: ${expense.label}`)}
          >
            <CheckCircle2 aria-hidden />
            {tr("Accepter", "Accept")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-10"
            disabled={busy}
            onClick={() => void review(false)}
            aria-label={tr(`Refuser : ${expense.label}`, `Refuse: ${expense.label}`)}
          >
            <Ban aria-hidden />
            {tr("Refuser", "Refuse")}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Vignette de la photo du reçu ; un clic l'ouvre en grand (adresse signée, valable une heure). */
function ReceiptPhoto({ path, label }: { path: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void missionReceiptUrl(path, undefined, 3600).then((signed) => {
      if (!live) return;
      setUrl(signed);
      setFailed(!signed);
    });
    return () => {
      live = false;
    };
  }, [path]);
  if (failed) return <p className="text-xs text-muted-foreground">{tr("Photo du reçu indisponible.", "Receipt photo unavailable.")}</p>;
  return (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-3 rounded-lg border border-border bg-soft p-1.5 pr-3 text-sm font-semibold hover:bg-soft-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="mission-expense-receipt"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={tr(`Reçu : ${label}`, `Receipt: ${label}`)} className="size-14 rounded object-cover" loading="lazy" />
      ) : (
        <span className="size-14 animate-pulse rounded bg-muted" aria-hidden />
      )}
      <span className="flex items-center gap-1.5">
        <Camera className="size-4" aria-hidden />
        {tr("Voir la photo du reçu", "View the receipt photo")}
      </span>
    </a>
  );
}

function AdvanceForm({ orgId, projectId, missionId, onAdded }: { orgId: string; projectId: string; missionId: string; onAdded: () => Promise<void> }) {
  const id = useId();
  const [amount, setAmount] = useState("");
  const [givenOn, setGivenOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<AdvanceMethod>("cash");
  const [reference, setReference] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (value == null || value <= 0 || !givenOn) return toast.error(tr("Renseignez le montant et la date.", "Fill in the amount and date."));
    setPending(true);
    const { error } = await addAdvance(orgId, projectId, { mission_id: missionId, amount: value, given_on: givenOn, method, reference: reference.trim() });
    setPending(false);
    if (error) return toast.error(budgetError(error));
    setAmount("");
    setReference("");
    toast.success(tr("Avance enregistrée.", "Advance recorded."));
    await onAdded();
  }

  return (
    <form onSubmit={submit} aria-label={tr("Remettre une avance", "Give an advance")} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
      <div>
        <Label htmlFor={`${id}-amount`}>{tr("Montant de l'avance", "Advance amount")}</Label>
        <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </div>
      <div>
        <Label htmlFor={`${id}-date`}>{tr("Remise le", "Given on")}</Label>
        <Input id={`${id}-date`} type="date" value={givenOn} onChange={(event) => setGivenOn(event.target.value)} />
      </div>
      <div>
        <Label htmlFor={`${id}-method`}>{tr("Moyen", "Method")}</Label>
        <select id={`${id}-method`} className={selectClass} value={method} onChange={(event) => setMethod(event.target.value as AdvanceMethod)}>
          {ADVANCE_METHODS.map((item) => (
            <option key={item} value={item}>
              {advanceMethodLabel(item)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor={`${id}-ref`}>{tr("Référence (facultatif)", "Reference (optional)")}</Label>
        <Input id={`${id}-ref`} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        <Plus aria-hidden />
        {tr("Remettre une avance", "Give an advance")}
      </Button>
    </form>
  );
}

function CloseForm({
  mission,
  balance,
  pending,
  money,
  onClosed,
}: {
  mission: Mission;
  balance: number;
  pending: number;
  money: (value: number) => string;
  onClosed: () => Promise<void>;
}) {
  const id = useId();
  const [returned, setReturned] = useState(() => (balance > 0 ? String(balance) : "0"));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(returned || "0");
    if (value == null || value < 0) return toast.error(tr("Montant rendu invalide.", "Invalid returned amount."));
    setBusy(true);
    const { error } = await closeMission(mission.id, value, note.trim());
    setBusy(false);
    if (error) return toast.error(budgetError(error));
    toast.success(tr("Mission clôturée.", "Mission closed."));
    await onClosed();
  }

  return (
    <form onSubmit={submit} aria-label={tr("Clôturer la mission", "Close the mission")} className="space-y-2 rounded-lg border border-dashed border-border p-3">
      <p className="text-sm">
        {pending > 0
          ? tr(`Examinez d'abord les dépenses en attente (${money(pending)}).`, `First review the pending expenses (${money(pending)}).`)
          : balance > 0
            ? tr(`Le superviseur doit rendre ${money(balance)}.`, `The supervisor must return ${money(balance)}.`)
            : balance < 0
              ? tr(`L'organisation doit rembourser ${money(-balance)} au superviseur.`, `The organisation must repay ${money(-balance)} to the supervisor.`)
              : tr("Avances et dépenses acceptées s'équilibrent.", "Advances and accepted expenses balance out.")}
      </p>
      <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
        <div>
          <Label htmlFor={`${id}-returned`}>{tr("Reliquat rendu", "Amount returned")}</Label>
          <Input id={`${id}-returned`} inputMode="decimal" value={returned} onChange={(event) => setReturned(event.target.value)} />
        </div>
        <div>
          <Label htmlFor={`${id}-note`}>{tr("Note de clôture (facultatif)", "Closing note (optional)")}</Label>
          <Input id={`${id}-note`} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <Button type="submit" variant="outline" disabled={busy || pending > 0}>
          <Lock aria-hidden />
          {tr("Clôturer la mission", "Close the mission")}
        </Button>
      </div>
    </form>
  );
}
