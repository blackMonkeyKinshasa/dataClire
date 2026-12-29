"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Camera, CircleCheck, Clock, FilePenLine, FileText, Loader2, Plus, Receipt, Send, Trash2, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import {
  cloudMissionExpense,
  cloudMissionReceipt,
  cloudMissionReport,
  cloudMyMissions,
  cloudRemoveMissionReceipt,
  cloudWithdrawMissionExpense,
  type FieldMission,
  type FieldMissionExpense,
} from "@/lib/collect/client/cloud";
import { compressReceiptPhoto, deletePendingPhoto, loadPendingPhoto, receiptOutbox, savePendingPhoto } from "@/lib/budget/receipt-photo";
import { categoryLabel, formatMoney, parseAmount, type BudgetCategory } from "@/lib/budget/budget";
import {
  MISSION_CATEGORIES,
  missionExpenseStatusLabel,
  missionExpenseStatusTone,
  missionOutbox,
  missionTotals,
  type PendingMissionExpense,
} from "@/lib/budget/missions";
import { formatDate } from "@/lib/budget/finance";
import {
  loadReportDraft,
  MISSION_REPORT_FIELDS,
  MISSION_REPORT_KINDS,
  missionReportFieldHint,
  missionReportFieldLabel,
  missionReportKindLabel,
  missionReportOutbox,
  missionReportStatusLabel,
  missionReportStatusTone,
  saveReportDraft,
  type MissionReport,
  type MissionReportText,
  type PendingMissionReport,
} from "@/lib/budget/mission-report";
import { newSubmissionId } from "@/lib/collect/form";
import { tr } from "@/lib/i18n";

const fieldClass =
  "box-border block w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/**
 * Téléphone du superviseur (ADR 0023) : ses missions, l'enveloppe et les avances reçues,
 * et la déclaration de ses dépenses, même hors réseau (file d'attente locale).
 */
export function FieldMissionsPanel({ agentId, online, refreshKey }: { agentId: string; online: boolean; refreshKey?: string | null }) {
  const [missions, setMissions] = useState<FieldMission[] | null>(null);
  const [pending, setPending] = useState<PendingMissionExpense[]>([]);
  const [pendingReports, setPendingReports] = useState<PendingMissionReport[]>([]);
  const [pendingPhotos, setPendingPhotos] = useState<string[]>([]);

  const flush = useCallback(async () => {
    const result = await missionOutbox.flush(agentId, (item) => cloudMissionExpense(item));
    setPending(missionOutbox.list(agentId));
    const reports = result.offline ? { sent: 0, rejected: [], offline: true } : await missionReportOutbox.flush(agentId, (item) => cloudMissionReport(item));
    setPendingReports(missionReportOutbox.list(agentId));
    // Photos des reçus : après les dépenses, qu'elles rattachent.
    const photos = result.offline
      ? { sent: 0, rejected: [], offline: true }
      : await receiptOutbox.flush(agentId, async (item) => {
          // Dépense pas encore partie (envois limités) : la photo attend avec elle.
          if (missionOutbox.list(agentId).some((expense) => expense.clientId === item.clientId)) throw new Error("too_many_attempts");
          const photo = await loadPendingPhoto(agentId, item.clientId);
          if (photo) await cloudMissionReceipt(agentId, item.clientId, photo);
          await deletePendingPhoto(agentId, item.clientId);
        });
    for (const item of photos.rejected) await deletePendingPhoto(agentId, item.clientId).catch(() => undefined);
    setPendingPhotos(receiptOutbox.list(agentId).map((item) => item.clientId));
    if (photos.rejected.length) {
      toast.error(
        tr(
          `${photos.rejected.length} photo(s) de reçu non rattachée(s) : dépense déjà examinée ou retirée.`,
          `${photos.rejected.length} receipt photo(s) not attached: expense already reviewed or withdrawn.`,
        ),
      );
    }
    if (reports.rejected.length) {
      toast.error(
        tr(
          `${reports.rejected.length} rapport(s) refusé(s) : période ou texte invalide, ou rapport déjà examiné.`,
          `${reports.rejected.length} report(s) refused: invalid period or text, or report already reviewed.`,
        ),
      );
    }
    if (result.rejected.length) {
      toast.error(
        tr(
          `${result.rejected.length} dépense(s) refusée(s) : mission clôturée ou montant invalide.`,
          `${result.rejected.length} expense(s) refused: mission closed or invalid amount.`,
        ),
      );
    }
    if (!result.offline) {
      try {
        setMissions(await cloudMyMissions());
      } catch {
        // Réseau perdu entre-temps : la liste reste celle d'avant.
      }
    }
    return { ...result, reportsSent: reports.sent, photosSent: photos.sent, offline: result.offline || reports.offline || photos.offline };
  }, [agentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPending(missionOutbox.list(agentId));
    setPendingReports(missionReportOutbox.list(agentId));
    setPendingPhotos(receiptOutbox.list(agentId).map((item) => item.clientId));
    if (online) void flush();
  }, [agentId, online, flush, refreshKey]);

  async function declare(item: PendingMissionExpense, photo: Blob | null) {
    if (photo && (await keepPhoto(item.clientId, item.missionId, photo)) === false) return;
    missionOutbox.add(agentId, item);
    setPending(missionOutbox.list(agentId));
    const result = online ? await flush() : { sent: 0, offline: true };
    if (result.sent) toast.success(tr("Dépense envoyée : le chercheur va l'examiner.", "Expense sent: the researcher will review it."));
    else if (result.offline)
      toast.info(tr("Pas de réseau : la dépense partira dès le retour du réseau.", "No network: the expense will be sent when the network is back."));
  }

  /** Garde la photo sur le téléphone jusqu'à son envoi ; faux si la mémoire du téléphone la refuse. */
  async function keepPhoto(clientId: string, missionId: string, photo: Blob) {
    try {
      await savePendingPhoto(agentId, clientId, photo);
    } catch {
      toast.error(tr("Photo non enregistrée : libérez de la place sur le téléphone.", "Photo not saved: free some space on the phone."));
      return false;
    }
    receiptOutbox.add(agentId, { clientId, missionId });
    setPendingPhotos(receiptOutbox.list(agentId).map((item) => item.clientId));
    return true;
  }

  /** Photo ajoutée après coup à une dépense encore à examiner. */
  async function addPhoto(expense: FieldMissionExpense, missionId: string, photo: Blob) {
    if (!(await keepPhoto(expense.clientId, missionId, photo))) return;
    const result = online ? await flush() : { photosSent: 0, offline: true };
    if (result.photosSent) toast.success(tr("Photo du reçu envoyée.", "Receipt photo sent."));
    else if (result.offline)
      toast.info(tr("Pas de réseau : la photo partira dès le retour du réseau.", "No network: the photo will be sent when the network is back."));
  }

  async function sendReport(item: PendingMissionReport) {
    missionReportOutbox.add(agentId, item);
    setPendingReports(missionReportOutbox.list(agentId));
    saveReportDraft(agentId, item.missionId, null);
    const result = online ? await flush() : { reportsSent: 0, offline: true };
    if (result.reportsSent) toast.success(tr("Rapport envoyé à votre supérieur.", "Report sent to your supervisor."));
    else if (result.offline)
      toast.info(tr("Pas de réseau : le rapport partira dès le retour du réseau.", "No network: the report will be sent when the network is back."));
  }

  async function withdraw(expense: FieldMissionExpense) {
    try {
      if (expense.hasReceipt) await cloudRemoveMissionReceipt(agentId, expense.clientId);
      const done = await cloudWithdrawMissionExpense(expense.id);
      if (!done) toast.error(tr("Cette dépense a déjà été examinée.", "This expense has already been reviewed."));
      await flush();
    } catch {
      toast.error(tr("Retrait impossible : vérifiez le réseau.", "Could not withdraw: check the network."));
    }
  }

  // Rien à montrer tant qu'aucune mission n'est confiée (et rien en attente).
  if (!missions?.length && !pending.length && !pendingReports.length) return null;

  return (
    <section className="space-y-3" aria-labelledby="field-missions-title" data-testid="field-missions">
      <h2 id="field-missions-title" className="flex items-center gap-2 text-lg font-semibold">
        <Wallet className="size-5 text-cyan-700 dark:text-cyan-300" aria-hidden />
        {tr("Mes missions", "My missions")}
      </h2>
      {pending.length > 0 && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-800 dark:text-amber-300" role="status">
          {tr(`${pending.length} dépense(s) en attente de réseau`, `${pending.length} expense(s) waiting for the network`)}
        </p>
      )}
      {pendingReports.length > 0 && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-800 dark:text-amber-300" role="status">
          {tr(`${pendingReports.length} rapport(s) en attente de réseau`, `${pendingReports.length} report(s) waiting for the network`)}
        </p>
      )}
      {pendingPhotos.length > 0 && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-800 dark:text-amber-300" role="status">
          {tr(`${pendingPhotos.length} photo(s) de reçu en attente de réseau`, `${pendingPhotos.length} receipt photo(s) waiting for the network`)}
        </p>
      )}
      {(missions ?? []).map((mission) => (
        <MissionCard
          key={mission.id}
          agentId={agentId}
          mission={mission}
          pendingPhotos={pendingPhotos}
          onDeclare={declare}
          onWithdraw={withdraw}
          onPhoto={addPhoto}
          onReport={sendReport}
        />
      ))}
    </section>
  );
}

function MissionCard({
  agentId,
  mission,
  pendingPhotos,
  onDeclare,
  onWithdraw,
  onPhoto,
  onReport,
}: {
  agentId: string;
  mission: FieldMission;
  pendingPhotos: string[];
  onDeclare: (item: PendingMissionExpense, photo: Blob | null) => Promise<void>;
  onWithdraw: (expense: FieldMissionExpense) => Promise<void>;
  onPhoto: (expense: FieldMissionExpense, missionId: string, photo: Blob) => Promise<void>;
  onReport: (item: PendingMissionReport) => Promise<void>;
}) {
  const money = (value: number) => formatMoney(value, mission.currency);
  const totals = missionTotals(mission, [{ amount: mission.advanced }], mission.expenses);
  const open = mission.status === "open";
  const [writing, setWriting] = useState(false);

  return (
    <Card className="space-y-3 p-4" data-testid="field-mission">
      <div>
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {mission.title}
          {open ? <Badge tone="emerald">{tr("En cours", "Ongoing")}</Badge> : <Badge tone="slate">{tr("Clôturée", "Closed")}</Badge>}
        </p>
        <p className="text-xs text-muted-foreground">
          {mission.project}
          {mission.surveyTitle ? ` · ${mission.surveyTitle}` : ""}
          {mission.place ? ` · ${mission.place}` : ""} · {formatDate(mission.startsOn)} → {formatDate(mission.endsOn)}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-sm">
        {(
          [
            [tr("Enveloppe", "Envelope"), money(totals.budget)],
            [tr("Reçu (avances)", "Received (advances)"), money(totals.advanced)],
            [tr("Dépenses acceptées", "Accepted expenses"), money(totals.accepted)],
            [tr("En attente d'examen", "Awaiting review"), money(totals.pending)],
            [tr("Reste dans l'enveloppe", "Left in the envelope"), money(totals.remaining)],
            [totals.inHand >= 0 ? tr("Argent en main", "Cash in hand") : tr("Avancé de votre poche", "Paid from your pocket"), money(Math.abs(totals.inHand))],
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-background/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {!open && (
        <p className="text-sm text-muted-foreground">
          {tr(`Mission soldée : ${money(totals.returned)} rendu(s).`, `Mission settled: ${money(totals.returned)} returned.`)}
          {mission.closingNote ? ` ${mission.closingNote}` : ""}
        </p>
      )}

      {open &&
        (writing ? (
          <ExpenseForm
            mission={mission}
            onCancel={() => setWriting(false)}
            onSubmit={async (item, photo) => {
              setWriting(false);
              await onDeclare(item, photo);
            }}
          />
        ) : (
          <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={() => setWriting(true)}>
            <Plus className="size-5" aria-hidden />
            {tr("Déclarer une dépense", "Declare an expense")}
          </Button>
        ))}

      {mission.expenses.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm" aria-label={tr("Mes dépenses", "My expenses")}>
          {mission.expenses.map((expense) => (
            <li key={expense.id} className="space-y-1 px-3 py-2" data-testid="field-mission-expense">
              <p className="flex flex-wrap items-center gap-2">
                <Receipt className="size-4 text-muted-foreground" aria-hidden />
                <span className="font-semibold">{expense.label}</span>
                <Badge tone={missionExpenseStatusTone(expense.status)}>{missionExpenseStatusLabel(expense.status)}</Badge>
                <span className="ml-auto font-semibold tabular-nums">{money(expense.amount)}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {formatDate(expense.spentOn)} · {categoryLabel(expense.category as BudgetCategory)}
                {expense.payee ? ` · ${expense.payee}` : ""}
              </p>
              {expense.note && (
                <p className={expense.status === "rejected" ? "text-sm font-semibold text-rose-700 dark:text-rose-300" : "text-sm"}>
                  {expense.status === "rejected" ? tr(`Motif du refus : ${expense.note}`, `Reason: ${expense.note}`) : expense.note}
                </p>
              )}
              {expense.hasReceipt ? (
                <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CircleCheck className="size-4" aria-hidden />
                  {tr("Photo du reçu jointe", "Receipt photo attached")}
                </p>
              ) : pendingPhotos.includes(expense.clientId) ? (
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <Clock className="size-4" aria-hidden />
                  {tr("Photo du reçu en attente de réseau", "Receipt photo waiting for the network")}
                </p>
              ) : null}
              {open && expense.status === "submitted" && (
                <div className="flex flex-wrap gap-2">
                  {!expense.hasReceipt && !pendingPhotos.includes(expense.clientId) && (
                    <PhotoButton
                      label={tr("Ajouter la photo du reçu", "Add the receipt photo")}
                      onPhoto={(photo) => onPhoto(expense, mission.id, photo)}
                    />
                  )}
                  <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => void onWithdraw(expense)}>
                    <Trash2 className="size-4" aria-hidden />
                    {tr("Retirer (erreur de saisie)", "Withdraw (typo)")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <MissionReports agentId={agentId} mission={mission} onReport={onReport} />
    </Card>
  );
}

/** Rapports de mission : rédiger (brouillon gardé sur le téléphone), suivre l'avis, compléter et renvoyer. */
function MissionReports({ agentId, mission, onReport }: { agentId: string; mission: FieldMission; onReport: (item: PendingMissionReport) => Promise<void> }) {
  const [editing, setEditing] = useState<(MissionReportText & { reportId: string | null }) | null>(null);

  function start(report?: MissionReport) {
    const draft = loadReportDraft(agentId, mission.id);
    if (report) {
      setEditing(draft?.reportId === report.id ? draft : { ...report, reportId: report.id });
      return;
    }
    const today = localToday();
    setEditing(
      draft && !draft.reportId
        ? draft
        : {
            reportId: null,
            kind: mission.status === "closed" || mission.endsOn <= today ? "final" : "interim",
            periodStart: mission.startsOn,
            periodEnd: mission.endsOn < today ? mission.endsOn : today,
            activities: "",
            results: "",
            difficulties: "",
            recommendations: "",
          },
    );
  }

  return (
    <section className="space-y-2 border-t border-border pt-3" aria-label={tr(`Rapports de mission : ${mission.title}`, `Mission reports: ${mission.title}`)}>
      <p className="flex items-center gap-2 text-sm font-semibold">
        <FileText className="size-4 text-cyan-700 dark:text-cyan-300" aria-hidden />
        {tr("Rapports à mon supérieur", "Reports to my supervisor")}
      </p>
      {editing ? (
        <MissionReportForm
          agentId={agentId}
          mission={mission}
          initial={editing}
          onCancel={() => setEditing(null)}
          onSubmit={async (item) => {
            setEditing(null);
            await onReport(item);
          }}
        />
      ) : (
        <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={() => start()}>
          <FilePenLine className="size-5" aria-hidden />
          {loadReportDraft(agentId, mission.id)?.reportId === null
            ? tr("Reprendre le brouillon de rapport", "Resume the report draft")
            : tr("Rédiger un rapport de mission", "Write a mission report")}
        </Button>
      )}
      {mission.reports.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm" aria-label={tr("Mes rapports", "My reports")}>
          {mission.reports.map((report) => (
            <li key={report.id} className="space-y-1 px-3 py-2" data-testid="field-mission-report">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{missionReportKindLabel(report.kind)}</span>
                <Badge tone={missionReportStatusTone(report.status)}>{missionReportStatusLabel(report.status)}</Badge>
                {report.revision > 1 && <span className="text-xs text-muted-foreground">{tr(`version ${report.revision}`, `version ${report.revision}`)}</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatDate(report.periodStart)} → {formatDate(report.periodEnd)}
              </p>
              {report.note && (
                <p className={report.status === "changes_requested" ? "text-sm font-semibold text-rose-700 dark:text-rose-300" : "text-sm"}>
                  {report.status === "changes_requested"
                    ? tr(`À compléter : ${report.note}`, `To complete: ${report.note}`)
                    : tr(`Avis : ${report.note}`, `Review: ${report.note}`)}
                </p>
              )}
              {report.status === "changes_requested" && !editing && (
                <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => start(report)}>
                  <FilePenLine className="size-4" aria-hidden />
                  {tr("Compléter et renvoyer", "Complete and resend")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MissionReportForm({
  agentId,
  mission,
  initial,
  onCancel,
  onSubmit,
}: {
  agentId: string;
  mission: FieldMission;
  initial: MissionReportText & { reportId: string | null };
  onCancel: () => void;
  onSubmit: (item: PendingMissionReport) => Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);

  // Chaque frappe est gardée sur le téléphone : rien n'est perdu si l'appli se ferme.
  function update(patch: Partial<MissionReportText>) {
    setDraft((current) => {
      const next = { ...current, ...patch };
      saveReportDraft(agentId, mission.id, next);
      return next;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.activities.trim()) return toast.error(tr("Décrivez au moins les activités réalisées.", "Describe at least the activities carried out."));
    if (draft.periodEnd < draft.periodStart)
      return toast.error(tr("La fin de la période doit suivre le début.", "The end of the period must follow the start."));
    setBusy(true);
    await onSubmit({
      ...draft,
      activities: draft.activities.trim(),
      results: draft.results.trim(),
      difficulties: draft.difficulties.trim(),
      recommendations: draft.recommendations.trim(),
      clientId: newSubmissionId(),
      missionId: mission.id,
    });
    setBusy(false);
  }

  return (
    <form
      className="space-y-3 rounded-lg border border-question-border border-l-4 border-l-question-accent bg-question p-3"
      onSubmit={(event) => void submit(event)}
      aria-label={draft.reportId ? tr("Compléter le rapport", "Complete the report") : tr("Nouveau rapport de mission", "New mission report")}
    >
      <div className="space-y-1">
        <label htmlFor={`${id}-kind`} className="text-sm font-semibold">
          {tr("Type de rapport", "Report type")}
        </label>
        <select
          id={`${id}-kind`}
          className={`${fieldClass} h-12`}
          value={draft.kind}
          onChange={(event) => update({ kind: event.target.value as MissionReportText["kind"] })}
        >
          {MISSION_REPORT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {missionReportKindLabel(kind)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-from`} className="text-sm font-semibold">
            {tr("Du", "From")}
          </label>
          <input
            id={`${id}-from`}
            type="date"
            required
            className={`${fieldClass} h-12`}
            value={draft.periodStart}
            onChange={(event) => update({ periodStart: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-to`} className="text-sm font-semibold">
            {tr("Au", "To")}
          </label>
          <input
            id={`${id}-to`}
            type="date"
            required
            className={`${fieldClass} h-12`}
            value={draft.periodEnd}
            onChange={(event) => update({ periodEnd: event.target.value })}
          />
        </div>
      </div>
      {MISSION_REPORT_FIELDS.map((field) => (
        <div key={field} className="space-y-1">
          <label htmlFor={`${id}-${field}`} className="text-sm font-semibold">
            {missionReportFieldLabel(field)}
            {field === "activities" ? "" : tr(" (facultatif)", " (optional)")}
          </label>
          <p id={`${id}-${field}-hint`} className="text-xs text-muted-foreground">
            {missionReportFieldHint(field)}
          </p>
          <textarea
            id={`${id}-${field}`}
            aria-describedby={`${id}-${field}-hint`}
            required={field === "activities"}
            maxLength={4000}
            className={`${fieldClass} min-h-28 py-2`}
            value={draft[field]}
            onChange={(event) => update({ [field]: event.target.value })}
          />
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        {tr(
          "Brouillon gardé sur ce téléphone. Les dépenses et avances de la mission sont jointes automatiquement au rapport.",
          "Draft kept on this phone. The mission's expenses and advances are attached to the report automatically.",
        )}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" className="h-12 flex-1" onClick={onCancel}>
          {tr("Plus tard", "Later")}
        </Button>
        <Button type="submit" variant="accent" className="h-12 flex-1" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
          {tr("Envoyer le rapport", "Send the report")}
        </Button>
      </div>
    </form>
  );
}

function ExpenseForm({
  mission,
  onCancel,
  onSubmit,
}: {
  mission: FieldMission;
  onCancel: () => void;
  onSubmit: (item: PendingMissionExpense, photo: Blob | null) => Promise<void>;
}) {
  const id = useId();
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [spentOn, setSpentOn] = useState(localToday);
  const [category, setCategory] = useState<BudgetCategory>("transport");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [payee, setPayee] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (!label.trim() || value == null || value <= 0) return toast.error(tr("Indiquez l'objet et le montant.", "Enter the purpose and amount."));
    setBusy(true);
    await onSubmit({ clientId: newSubmissionId(), missionId: mission.id, spentOn, category, label: label.trim(), amount: value, payee: payee.trim() }, photo);
    setBusy(false);
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)} aria-label={tr("Nouvelle dépense", "New expense")}>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-date`} className="text-sm font-semibold">
            {tr("Date", "Date")}
          </label>
          <input id={`${id}-date`} type="date" required className={`${fieldClass} h-12`} value={spentOn} onChange={(event) => setSpentOn(event.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-amount`} className="text-sm font-semibold">
            {tr(`Montant (${mission.currency})`, `Amount (${mission.currency})`)}
          </label>
          <input
            id={`${id}-amount`}
            inputMode="decimal"
            required
            className={`${fieldClass} h-12`}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-category`} className="text-sm font-semibold">
          {tr("Catégorie", "Category")}
        </label>
        <select id={`${id}-category`} className={`${fieldClass} h-12`} value={category} onChange={(event) => setCategory(event.target.value as BudgetCategory)}>
          {MISSION_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {categoryLabel(item)}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-label`} className="text-sm font-semibold">
          {tr("Objet de la dépense", "What it was for")}
        </label>
        <input
          id={`${id}-label`}
          required
          maxLength={160}
          className={`${fieldClass} h-12`}
          placeholder={tr("Ex. : moto-taxi vers le village 4", "E.g. motorbike taxi to village 4")}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-payee`} className="text-sm font-semibold">
          {tr("Payé à (facultatif)", "Paid to (optional)")}
        </label>
        <input id={`${id}-payee`} maxLength={160} className={`${fieldClass} h-12`} value={payee} onChange={(event) => setPayee(event.target.value)} />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">{tr("Photo du reçu (conseillée)", "Receipt photo (recommended)")}</p>
        {photo ? (
          <ReceiptPreview photo={photo} onRemove={() => setPhoto(null)} />
        ) : (
          <PhotoButton label={tr("Photographier le reçu", "Take a photo of the receipt")} onPhoto={async (taken) => setPhoto(taken)} />
        )}
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" className="h-12 flex-1" onClick={onCancel}>
          {tr("Annuler", "Cancel")}
        </Button>
        <Button type="submit" variant="accent" className="h-12 flex-1" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
          {tr("Envoyer la dépense", "Send the expense")}
        </Button>
      </div>
    </form>
  );
}

/** Bouton qui ouvre l'appareil photo (ou la galerie) ; la photo est réduite avant d'être gardée. */
function PhotoButton({ label, onPhoto }: { label: string; onPhoto: (photo: Blob) => Promise<void> }) {
  const [busy, setBusy] = useState(false);

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      await onPhoto(await compressReceiptPhoto(file));
    } catch {
      toast.error(tr("Photo illisible : reprenez-la, ou choisissez une image JPEG ou PNG.", "Unreadable photo: take it again, or choose a JPEG or PNG image."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-soft px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-ring hover:bg-soft-hover">
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
      {label}
      <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(event) => void choose(event)} />
    </label>
  );
}

function ReceiptPreview({ photo, onRemove }: { photo: Blob; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(photo);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo]);
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-2">
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={tr("Aperçu du reçu", "Receipt preview")} className="size-16 rounded object-cover" />
      )}
      <p className="flex-1 text-sm">
        <CircleCheck className="mr-1 inline size-4 text-emerald-700 dark:text-emerald-300" aria-hidden />
        {tr(`Photo prête (${Math.max(1, Math.round(photo.size / 1024))} Ko)`, `Photo ready (${Math.max(1, Math.round(photo.size / 1024))} KB)`)}
      </p>
      <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onRemove}>
        <X className="size-4" aria-hidden />
        {tr("Retirer", "Remove")}
      </Button>
    </div>
  );
}
