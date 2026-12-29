"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import { AlertTriangle, CheckCircle2, ChevronDown, CloudOff, CloudUpload, Download, FilePlus2, FileText, KeyRound, Loader2, LogOut, RefreshCw, ScanLine, ShieldCheck, Trash2, Wifi } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/section-header";
import { Badge, Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { BackBar } from "@/components/layout/back-bar";
import { LogoMark } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/i18n/locale-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { RecordFiller } from "@/components/collect/field/record-filler";
import { QuotaProgress } from "@/components/collect/quota-progress";
import { cancelCorrection, markForResend, reopenForCorrection } from "@/lib/collect/client/resend";
import { quotaState } from "@/lib/collect/quota";
import { CorrectionFiller } from "@/components/collect/field/correction-filler";
import { QrScanner } from "@/components/collect/field/qr-scanner";
import { SupervisorHome } from "@/components/collect/field/supervisor-home";
import { FieldReportsPanel } from "@/components/collect/field/field-reports";
import { cleanAccessCode, codeFromHash } from "@/lib/collect/access-link";
import { usePersistentOpen } from "@/components/ui/collapsible";
import { FieldHelp } from "@/components/ui/field-help";
import { isReservedKey, newSubmissionId, ZONE_KEY } from "@/lib/collect/form";
import { ZonePicker } from "@/components/collect/field/zone-picker";
import { CasePicker, type PickedCase } from "@/components/collect/field/case-picker";
import type { FieldCase } from "@/lib/collect/types";
import {
  allQueries,
  allRecords,
  currentForms,
  deleteSentRecords,
  discardEmptyDraft,
  formKey,
  getForm,
  getSession,
  putRecord,
  requestPersistentStorage,
  saveSession,
  type LocalQuery,
  type LocalRecord,
  type Session,
} from "@/lib/collect/client/db";
import { exportBackup, signIn, syncNow, type SyncOutcome } from "@/lib/collect/client/sync";
import { pendingMediaCount } from "@/lib/collect/client/media";
import { cloudSignOut, fieldCloudEnabled } from "@/lib/collect/client/cloud";
import { captchaSiteKey, isCaptchaCancelled } from "@/lib/auth/captcha";
import type { AssignedForm } from "@/lib/collect/types";
import { getLocale, tr } from "@/lib/i18n";
import { autoSyncDelay, isBusy, onlineDelay, retryDelay } from "@/lib/collect/client/pacing";
import { cn, formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";

type Screen =
  | { kind: "home" }
  | { kind: "fill"; form: AssignedForm; record: LocalRecord }
  | { kind: "correct"; query: LocalQuery }
  | { kind: "zone"; form: AssignedForm }
  | { kind: "case"; form: AssignedForm; zoneId?: string };


function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

function errorText(code: string) {
  const messages: Record<string, () => string> = {
    wrong_code: () => tr("Code d'accès incorrect ou désactivé.", "Wrong or disabled access code."),
    too_many_attempts: () => tr("Trop d'essais. Réessayez dans 15 minutes.", "Too many attempts. Try again in 15 minutes."),
    network: () => tr("Pas de connexion au serveur. Les fiches restent sur le téléphone.", "No connection to the server. Records stay on the phone."),
    checksum: () => tr("Fiche abîmée pendant l'envoi : refaites une sauvegarde et prévenez le superviseur.", "Record damaged in transit: make a backup and tell your supervisor."),
    conflict: () => tr("Une autre version de cette fiche existe déjà sur le serveur.", "Another version of this record already exists on the server."),
    not_assigned: () => tr("Cette enquête ne vous est plus attribuée : prévenez le superviseur.", "This survey is no longer assigned to you: tell your supervisor."),
    unknown_survey: () => tr("Enquête inconnue du serveur.", "Survey unknown to the server."),
    captcha: () => tr("Vérification anti-robot refusée. Réessayez.", "Bot check failed. Try again."),
    anonymous_disabled: () =>
      tr(
        "Connexion des téléphones désactivée sur le serveur : prévenez le responsable de l'étude.",
        "Phone sign-in is disabled on the server: tell the study lead.",
      ),
    not_published: () => tr("Questionnaire pas encore publié.", "Questionnaire not published yet."),
    busy: () => tr("Serveur très sollicité : les fiches restent sur le téléphone, réessayez plus tard.", "Server very busy: records stay on the phone, try again later."),
  };
  return (messages[code] ?? (() => tr(`Erreur : ${code}`, `Error: ${code}`)))();
}

/** Application des enquêteurs : fonctionne hors ligne, rien ne quitte le téléphone sans accusé du serveur. */
export function FieldApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [forms, setForms] = useState<AssignedForm[]>([]);
  const [records, setRecords] = useState<LocalRecord[]>([]);
  const [queries, setQueries] = useState<LocalQuery[]>([]);
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<{ at: string; outcome: SyncOutcome } | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [pendingMedia, setPendingMedia] = useState(0);
  const online = useOnline();
  const [confirmDialog, confirm] = useConfirm();
  // Code reçu par le lien d'un QR code (« /collect#code=… ») : lu une fois, puis effacé
  // de l'adresse et de l'historique (il ne doit pas rester visible ni être partagé).
  const [linkCode, setLinkCode] = useState<string | null>(null);
  useEffect(() => {
    const code = codeFromHash(window.location.hash);
    if (!window.location.hash) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (code) queueMicrotask(() => setLinkCode(code));
  }, []);

  const reload = useCallback(async () => {
    try {
      const [nextSession, nextForms, nextRecords, nextQueries] = await Promise.all([getSession(), currentForms(), allRecords(), allQueries()]);
      setSession(nextSession);
      setPendingMedia(nextSession ? await pendingMediaCount(nextSession).catch(() => 0) : 0);
      setForms(nextForms);
      setRecords(nextRecords);
      setQueries(nextQueries);
      setStorageError(null);
    } catch {
      setSession(null);
      setStorageError(
        tr(
          "Le stockage du téléphone est inaccessible (navigation privée ?). N'utilisez pas l'application dans ce mode : les fiches ne seraient pas gardées.",
          "Phone storage is unavailable (private browsing?). Do not use the app in this mode: records would not be kept.",
        ),
      );
    }
  }, []);

  const busyAttempt = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const syncRef = useRef<((manual?: boolean) => Promise<void>) | null>(null);
  const sync = useCallback(
    async (manual = false) => {
      setSyncing(true);
      // Seul le bouton « Envoyer » (manual) envoie les fiches ; le reste met à jour les questionnaires.
      const outcome = await syncNow({ send: manual });
      setSyncing(false);
      // Sans session, l'écran de connexion s'affiche : rien à noter.
      if (outcome.state !== "signed_out") setLastSync({ at: new Date().toISOString(), outcome });
      await reload();
      if (outcome.state === "done" && outcome.newQueries > 0) {
        toast.warning(tr(`${outcome.newQueries} nouvelle(s) demande(s) de correction.`, `${outcome.newQueries} new correction request(s).`));
      }
      if (!manual) return;
      if (outcome.state === "done") {
        const parts = [
          outcome.sent ? tr(`${outcome.sent} fiche(s) envoyée(s) et confirmée(s)`, `${outcome.sent} record(s) sent and confirmed`) : "",
          outcome.corrected ? tr(`${outcome.corrected} correction(s) envoyée(s)`, `${outcome.corrected} correction(s) sent`) : "",
          outcome.mediaSent ? tr(`${outcome.mediaSent} fichier(s) joint(s) envoyé(s)`, `${outcome.mediaSent} attached file(s) sent`) : "",
        ].filter(Boolean);
        if (outcome.mediaPending)
          toast.warning(
            tr(
              `${outcome.mediaPending} fichier(s) joint(s) pas encore envoyé(s) : ils restent sur le téléphone, touchez « Envoyer » à nouveau avec un meilleur réseau.`,
              `${outcome.mediaPending} attached file(s) not sent yet: they stay on the phone, tap “Send” again with a better network.`,
            ),
          );
        toast.success(parts.length ? `${parts.join(" · ")}.` : tr("Tout est à jour.", "Everything is up to date."));
        busyAttempt.current = 0;
      } else if (outcome.state === "offline") toast.warning(tr("Pas de réseau : réessayez « Envoyer » plus tard. Les fiches restent sur le téléphone.", "No network: tap “Send” again later. Records stay on the phone."));
      else if (outcome.state === "error" && isBusy(outcome.message)) {
        // Serveur occupé (ADR 0033) : nouvel essai automatique, à un moment tiré au hasard.
        const delay = retryDelay(busyAttempt.current);
        busyAttempt.current += 1;
        if (retryTimer.current) window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => void syncRef.current?.(true), delay);
        const minutes = Math.max(1, Math.round(delay / 60_000));
        toast.info(
          tr(
            `Serveur très sollicité : les fiches restent sur le téléphone. Nouvel essai automatique dans ${minutes} min environ.`,
            `Server very busy: records stay on the phone. Automatic retry in about ${minutes} min.`,
          ),
        );
      } else if (outcome.state === "error") toast.error(errorText(outcome.message));
    },
    [reload],
  );
  useEffect(() => {
    syncRef.current = sync;
    return () => {
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
    };
  }, [sync]);

  useEffect(() => {
    // Chargement depuis le stockage du téléphone, puis synchronisation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload().then(() => sync());
  }, [reload, sync]);

  // Questionnaires à jour (rien n'est envoyé) : retour du réseau, retour sur l'application,
  // et toutes les 1 à 3 minutes. Délais tirés au hasard (ADR 0033) : des milliers de
  // téléphones qui retrouvent le réseau ensemble n'arrivent pas tous à la même seconde.
  useEffect(() => {
    let online: number | null = null;
    let timer: number | null = null;
    const onOnline = () => {
      if (online) window.clearTimeout(online);
      online = window.setTimeout(() => void sync(), onlineDelay());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (document.visibilityState === "visible") void sync();
        schedule();
      }, autoSyncDelay());
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    schedule();
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      if (online) window.clearTimeout(online);
      if (timer) window.clearTimeout(timer);
    };
  }, [sync]);

  // Fiches non envoyées : on prévient avant de fermer l'onglet.
  const pending = records.filter((record) => record.status !== "sent");
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (records.some((record) => record.status === "ready") || queries.some((query) => query.status === "ready")) event.preventDefault();
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [records, queries]);

  const exitFiller = useCallback(() => {
    setScreen({ kind: "home" });
    void reload();
  }, [reload]);

  async function startRecord(form: AssignedForm, zoneId?: string, picked?: PickedCase) {
    if (!session) return;
    // Recensement (ADR 0032) : la zone se choisit avant la première question.
    if (form.zones?.length && !zoneId) {
      setScreen({ kind: "zone", form });
      return;
    }
    // Suivi de patients (ADR 0035) : puis le patient de la visite.
    if (form.followUp && !picked) {
      setScreen({ kind: "case", form, zoneId });
      return;
    }
    // Quota (ADR 0030) : fiches reçues + celles du téléphone pas encore confirmées.
    const waiting = records.filter(
      (record) => record.surveyId === form.surveyId && record.enumeratorId === session.enumerator.id && record.status !== "sent" && !record.sentVersion,
    ).length;
    const state = quotaState((form.received ?? 0) + waiting, form.quota);
    if (state === "reached" || state === "over") {
      const ok = await confirm({
        title: tr("Quota atteint", "Quota reached"),
        body: tr(
          `Votre quota pour cette enquête est de ${form.quota} fiche(s) et il est atteint (fiches non envoyées comprises). Une fiche en plus sera reçue, mais marquée « à vérifier ». Continuer ?`,
          `Your quota for this survey is ${form.quota} record(s) and it is reached (unsent records included). An extra record will be received, but marked “to review”. Continue?`,
        ),
        confirmLabel: tr("Saisir quand même", "Enter anyway"),
      });
      if (!ok) return;
    }
    const now = new Date().toISOString();
    const record: LocalRecord = {
      id: newSubmissionId(),
      surveyId: form.surveyId,
      version: form.version,
      answers: {
        ...(zoneId ? { [ZONE_KEY]: zoneId } : {}),
        ...(picked
          ? picked.isNew
            ? // Nouveau patient : la base crée le dossier avec ce code et ce nom.
              { _case: picked.id, _case_code: picked.code, ...(picked.label ? { _case_label: picked.label } : {}) }
            : // Patient connu : le libellé ne sert qu'à l'affichage sur le téléphone.
              { _case: picked.id, _case_label: [picked.code, picked.label].filter(Boolean).join(" · ") }
          : {}),
      },
      startedAt: now,
      updatedAt: now,
      status: "draft",
      attempts: 0,
      enumeratorId: session.enumerator.id,
    };
    try {
      await putRecord(record);
      setScreen({ kind: "fill", form, record });
    } catch {
      toast.error(tr("Impossible d'écrire sur le téléphone (stockage plein ?).", "Cannot write on the phone (storage full?)."));
    }
  }

  async function openRecord(record: LocalRecord) {
    const form = await getForm(formKey(record.surveyId, record.version));
    if (!form) {
      toast.error(tr("Questionnaire de cette fiche introuvable sur le téléphone.", "This record's questionnaire is missing on the phone."));
      return;
    }
    // Fiche envoyée : ouverte sur son récapitulatif (lecture, renvoi ou correction).
    setScreen({ kind: "fill", form, record: record.status === "sent" ? { ...record, position: Number.MAX_SAFE_INTEGER } : record });
  }

  /** Renvoi telle quelle (ADR 0030) : même identifiant, même empreinte → « déjà reçue ». */
  async function resendRecord(record: LocalRecord) {
    try {
      await putRecord(markForResend(record));
    } catch {
      toast.error(tr("Impossible d'écrire sur le téléphone (stockage plein ?).", "Cannot write on the phone (storage full?)."));
      return;
    }
    setScreen({ kind: "home" });
    toast.info(
      tr(
        "Fiche remise dans « Prêtes à envoyer ». Le serveur la reconnaîtra : aucun doublon.",
        "Record moved back to “Ready to send”. The server will recognise it: no duplicate.",
      ),
    );
    await reload();
  }

  /** Correction d'une fiche envoyée : même fiche, la version confirmée est mise de côté. */
  async function correctRecord(record: LocalRecord) {
    const reopened = reopenForCorrection(record);
    try {
      await putRecord(reopened);
    } catch {
      toast.error(tr("Impossible d'écrire sur le téléphone (stockage plein ?).", "Cannot write on the phone (storage full?)."));
      return;
    }
    await openRecord(reopened);
  }

  async function cancelRecordCorrection(record: LocalRecord) {
    await putRecord(cancelCorrection(record));
    setScreen({ kind: "home" });
    toast.success(tr("Correction annulée : la fiche reste celle reçue par le serveur.", "Correction cancelled: the record stays as received by the server."));
    await reload();
  }

  async function backup() {
    const blob = await exportBackup();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `moko-sauvegarde-${session?.enumerator.name.replace(/\W+/g, "_") ?? "telephone"}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast.success(tr("Sauvegarde enregistrée dans les téléchargements.", "Backup saved to downloads."));
  }

  async function clearSent() {
    const sent = records.filter((record) => record.status === "sent");
    if (!sent.length) return;
    const ok = await confirm({
      title: tr(`Effacer ${sent.length} fiche(s) envoyée(s) du téléphone ?`, `Erase ${sent.length} sent record(s) from the phone?`),
      body: tr(
        "Elles sont déjà confirmées par le serveur : seule la copie du téléphone est effacée. Les brouillons et fiches non envoyées ne sont jamais touchés.",
        "They are already confirmed by the server: only the phone copy is erased. Drafts and unsent records are never touched.",
      ),
      confirmLabel: tr("Effacer les fiches envoyées", "Erase sent records"),
      destructive: true,
    });
    if (!ok) return;
    const count = await deleteSentRecords(sent.map((record) => record.id));
    toast.success(tr(`${count} fiche(s) effacée(s) du téléphone.`, `${count} record(s) erased from the phone.`));
    await reload();
  }

  async function signOut() {
    const unsent =
      records.filter((record) => record.status !== "sent" && record.enumeratorId === session?.enumerator.id).length +
      queries.filter((query) => query.status === "ready" && query.enumeratorId === session?.enumerator.id).length;
    const ok = await confirm({
      title: tr("Se déconnecter ?", "Sign out?"),
      body: unsent
        ? tr(
            `${unsent} fiche(s) ne sont pas encore envoyées : elles RESTENT sur le téléphone ; vous pourrez les envoyer après vous être reconnecté avec votre code.`,
            `${unsent} record(s) are not sent yet: they STAY on the phone; you can send them after signing in again with your code.`,
          )
        : tr("Vous devrez saisir votre code d'accès pour revenir.", "You will need your access code to come back."),
      confirmLabel: tr("Se déconnecter", "Sign out"),
    });
    if (!ok) return;
    if (session?.mode === "cloud") await cloudSignOut();
    await saveSession(null);
    await reload();
  }

  if (storageError) {
    return (
      <Card className="m-4 space-y-2 border-rose-500/50 p-5 text-sm">
        <p className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-400">
          <AlertTriangle className="size-5" aria-hidden />
          {tr("Stockage indisponible", "Storage unavailable")}
        </p>
        <p>{storageError}</p>
      </Card>
    );
  }
  if (session === undefined) {
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
      </p>
    );
  }
  if (!session) return <SignIn onDone={() => sync()} pendingOnPhone={pending.length} linkCode={linkCode} />;
  // Superviseur de terrain (ADR 0019) : suivi de ses équipes, pas de saisie.
  if (session.role === "supervisor") {
    return (
      <>
        <SupervisorHome session={session} online={online} onSignOut={() => void signOut()} header={<DisplayControls />} />
        {confirmDialog}
      </>
    );
  }
  if (screen.kind === "fill") {
    return (
      <RecordFiller
        // Fiche rouverte pour correction : nouvel état de saisie (sinon l'écran resterait en lecture seule).
        key={`${screen.record.id}:${screen.record.status}`}
        form={screen.form}
        initial={screen.record}
        onExit={exitFiller}
        onFinished={() => {
          setScreen({ kind: "home" });
          toast.success(tr("Fiche terminée. Relisez-la si besoin, puis appuyez sur « Envoyer ».", "Record finished. Review it if needed, then tap “Send”."));
          void sync();
        }}
        onResend={(record) => void resendRecord(record)}
        onCorrect={(record) => void correctRecord(record)}
        onCancelCorrection={(record) => void cancelRecordCorrection(record)}
      />
    );
  }

  if (screen.kind === "zone") {
    return <ZonePicker form={screen.form} onBack={() => setScreen({ kind: "home" })} onPick={(zoneId) => void startRecord(screen.form, zoneId)} />;
  }

  if (screen.kind === "case") {
    // Patients inscrits sur ce téléphone et pas encore connus de la base : proposés aussi.
    const enrolledHere: FieldCase[] = records
      .filter((record) => record.surveyId === screen.form.surveyId && typeof record.answers._case_code === "string" && typeof record.answers._case === "string")
      .map((record) => ({
        id: record.answers._case as string,
        code: record.answers._case_code as string,
        label: typeof record.answers._case_label === "string" ? record.answers._case_label : "",
        visits: 1,
        lastVisit: record.updatedAt.slice(0, 10),
        lastValues: {},
      }));
    return (
      <CasePicker
        form={screen.form}
        enrolledHere={enrolledHere}
        agentName={session?.enumerator.name ?? ""}
        onBack={() => setScreen({ kind: "home" })}
        onPick={(picked) => void startRecord(screen.form, screen.zoneId, picked)}
      />
    );
  }

  if (screen.kind === "correct") {
    return (
      <CorrectionFiller
        initial={screen.query}
        onExit={exitFiller}
        onSaved={() => {
          setScreen({ kind: "home" });
          toast.success(tr("Correction enregistrée. Appuyez sur « Envoyer » pour la transmettre.", "Correction saved. Tap “Send” to transmit it."));
          void reload();
        }}
      />
    );
  }

  const mine = records.filter((record) => record.enumeratorId === session.enumerator.id);
  const myQueries = queries.filter((query) => query.enumeratorId === session.enumerator.id);
  const readyQueries = myQueries.filter((query) => query.status === "ready");
  const drafts = mine.filter((record) => record.status === "draft");
  const ready = mine.filter((record) => record.status === "ready");
  const rejected = mine.filter((record) => record.status === "rejected");
  const sent = mine.filter((record) => record.status === "sent");
  // Quelque chose à envoyer : « Envoyer » est alors l'action principale de l'écran, sinon c'est la saisie.
  const waiting = ready.length > 0 || readyQueries.length > 0 || Boolean(pendingMedia);

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 md:max-w-3xl md:p-6">
      <DisplayControls />
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">
          {tr("Enquêteur :", "Enumerator:")} <span className="font-semibold">{session.enumerator.name}</span>
          {session.project && <span className="text-muted-foreground"> · {session.project}</span>}
        </p>
        <span className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold", online ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
          {online ? <Wifi className="size-4" aria-hidden /> : <CloudOff className="size-4" aria-hidden />}
          {online ? tr("En ligne", "Online") : tr("Hors ligne", "Offline")}
        </span>
      </div>

      <Card className="space-y-3 p-4" data-testid="sync-card">
        <div className="flex items-center gap-3">
          <IconTile icon={waiting ? CloudUpload : CheckCircle2} tone={waiting ? "amber" : "emerald"} />
          <div className="min-w-0 flex-1 text-sm">
            {waiting ? (
              <>
                <p className="flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                  {[
                    ready.length ? tr(`${ready.length} fiche(s) en attente d'envoi`, `${ready.length} record(s) waiting to be sent`) : "",
                    readyQueries.length ? tr(`${readyQueries.length} correction(s) à envoyer`, `${readyQueries.length} correction(s) to send`) : "",
                    pendingMedia ? tr(`${pendingMedia} fichier(s) joint(s) à envoyer`, `${pendingMedia} attached file(s) to send`) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  <FieldHelp
                    side="bottom"
                    label={tr("Aide : envoi des fiches", "Help: sending records")}
                    text={tr(
                      "Rien ne part sans votre accord : touchez une fiche pour la relire ou la corriger, puis « Envoyer ». Elles restent sur le téléphone jusqu'à la confirmation du serveur.",
                      "Nothing leaves without you: tap a record to review or fix it, then “Send”. Records stay on the phone until the server confirms.",
                    )}
                  />
                </p>
              </>
            ) : (
              <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                {tr("Aucune fiche en attente", "No record waiting")}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {lastSync
                ? `${tr("Dernier essai", "Last attempt")} ${formatDateTime(lastSync.at)} · ${
                    lastSync.outcome.state === "done"
                      ? tr("réussi", "succeeded")
                      : lastSync.outcome.state === "offline"
                        ? tr("pas de réseau", "no network")
                        : lastSync.outcome.state === "error"
                          ? errorText(lastSync.outcome.message)
                          : tr("session expirée", "session expired")
                  }`
                : tr("Pas encore synchronisé", "Not synced yet")}
            </p>
          </div>
          <Button type="button" variant={waiting ? "accent" : "outline"} className="h-12" onClick={() => void sync(true)} disabled={syncing}>
            <RefreshCw className={cn("size-4", syncing && "animate-spin")} />
            {tr("Envoyer", "Send")}
          </Button>
        </div>
      </Card>

      {myQueries.length > 0 && (
        <PhoneSection id="queries" title={tr("Corrections demandées", "Corrections requested")} count={myQueries.length}>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-amber-500/40 bg-card" data-testid="query-list">
            {myQueries.map((query) => (
              <li key={query.id}>
                <button type="button" onClick={() => setScreen({ kind: "correct", query })} className="block min-h-14 w-full px-4 py-2.5 text-left">
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{query.message}</span>
                    {query.status === "ready" ? (
                      <Badge tone="emerald">{tr("Prête à envoyer", "Ready to send")}</Badge>
                    ) : (
                      <Badge tone="amber">{tr("À corriger", "To correct")}</Badge>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {query.surveyTitle} · {tr(`${query.fields.length} question(s) à revoir`, `${query.fields.length} question(s) to review`)}
                    {query.enteredBy && query.enteredBy !== session.enumerator.name ? ` · ${tr("saisie par", "entered by")} ${query.enteredBy}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </PhoneSection>
      )}

      {session.mode === "cloud" && forms.length > 0 && (
        <FieldReportsPanel
          agentId={session.enumerator.id}
          online={online}
          surveys={forms.filter((form) => form.status !== "draft").map((form) => ({ surveyId: form.surveyId, title: form.title }))}
        />
      )}

      <PhoneSection id="forms" title={tr("Questionnaires", "Questionnaires")} count={forms.length}>
        {forms.length === 0 ? (
          <Card className="px-4">
            <EmptyState
              compact
              title={tr("Aucun questionnaire reçu", "No questionnaire received")}
              description={tr(
                "Connectez-vous au réseau et appuyez sur « Envoyer » ; sinon, demandez au superviseur de vous attribuer l'enquête.",
                "Connect to the network and tap “Send”; otherwise ask your supervisor to assign you the survey.",
              )}
            />
          </Card>
        ) : (
          forms.map((form) => (
            <Card key={form.surveyId} className="space-y-3 p-4">
              <div className="flex items-start gap-3">
                <IconTile icon={FileText} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{form.title}</p>
                  <p className="text-xs text-muted-foreground">
                    v{form.version} · {form.form.questions.length} {tr("question(s)", "question(s)")}
                  </p>
                </div>
                {form.status === "closed" && <Badge tone="slate">{tr("Fermée", "Closed")}</Badge>}
              </div>
              {form.description && <p className="text-sm text-muted-foreground">{form.description}</p>}
              <QuotaProgress count={form.received ?? 0} quota={form.quota} label={tr("Mon quota (fiches reçues)", "My quota (records received)")} />
              <Button type="button" variant={waiting ? "outline" : "accent"} className="h-12 w-full text-base" disabled={form.status !== "open"} onClick={() => void startRecord(form)} aria-label={`${tr("Nouvelle fiche", "New record")} : ${form.title}`}>
                <FilePlus2 className="size-5" />
                {tr("Nouvelle fiche", "New record")}
              </Button>
            </Card>
          ))
        )}
      </PhoneSection>

      <RecordList id="rejected" title={tr("Fiches refusées", "Rejected records")} records={rejected} forms={forms} onOpen={openRecord} tone="rose" renderNote={(record) => errorText(record.lastError ?? "rejected")} onRetry={async (record) => {
        await putRecord({ ...record, status: "ready", lastError: undefined });
        await reload();
        void sync(true);
      }} />
      <RecordList id="drafts" title={tr("Brouillons", "Drafts")} records={drafts} forms={forms} onOpen={openRecord} onDiscard={async (record) => {
        if (await discardEmptyDraft(record.id)) await reload();
      }} />
      <RecordList
        id="ready"
        title={tr("Prêtes à envoyer", "Ready to send")}
        records={ready}
        forms={forms}
        grouped
        onOpen={openRecord}
        tone="amber"
        renderNote={() => tr("Toucher pour relire ou corriger avant l'envoi", "Tap to review or fix before sending")}
      />
      <RecordList
        id="sent"
        defaultOpen={false}
        title={tr("Envoyées et confirmées", "Sent and confirmed")}
        records={sent}
        forms={forms}
        grouped
        onOpen={openRecord}
        tone="emerald"
        footer={
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => void clearSent()}>
            <Trash2 className="size-4" />
            {tr("Libérer la place : effacer ces copies du téléphone", "Free up space: erase these copies from the phone")}
          </Button>
        }
      />

      <Card className="space-y-3 p-4 text-sm">
        <div className="flex items-center gap-3 border-b border-border pb-3">
        <IconTile icon={ShieldCheck} />
        <h2 className="flex items-center gap-1 text-base font-semibold">
          {tr("Sécurité des données", "Data safety")}
          <FieldHelp
            label={tr("Aide : sécurité des données", "Help: data safety")}
            text={tr(
              "Les fiches restent sur ce téléphone jusqu'à la confirmation du serveur. Si l'envoi est impossible longtemps, faites une sauvegarde et transmettez le fichier au superviseur.",
              "Records stay on this phone until the server confirms. If sending is impossible for a long time, make a backup and give the file to your supervisor.",
            )}
          />
        </h2>
        </div>
        {/* Sur une ligne ; l'un sous l'autre seulement si l'écran est trop étroit. */}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void backup()} tip={tr("Enregistrer un fichier de sauvegarde des fiches", "Save a backup file of the records")}>
            <Download className="size-4" />
            {tr("Sauvegarder", "Back up")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void signOut()}>
            <LogOut className="size-4" />
            {tr("Se déconnecter", "Sign out")}
          </Button>
        </div>
      </Card>
      {confirmDialog}
    </div>
  );
}

/** En-tête : logo, puis langue et thème comme sur le reste du site (choix gardés sur le téléphone). */
function DisplayControls() {
  return (
    <header className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <LogoMark className="rounded-[10px]" />
        <span className="truncate text-sm font-semibold">
          Moko
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <LanguageSwitch />
        <ThemeToggle />
      </div>
    </header>
  );
}

/**
 * Section repliable de l'accueil (titre + nombre toujours visibles). Le choix est
 * gardé sur le téléphone : une liste longue reste repliée.
 */
function PhoneSection({
  id,
  title,
  count,
  defaultOpen = true,
  children,
}: {
  id: string;
  title: string;
  count: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = usePersistentOpen(`collect-phone:${id}`, defaultOpen);
  const bodyId = `phone-section-${id}`;
  return (
    <section className="space-y-2">
      <h2>
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 border-b border-border text-left text-sm font-semibold"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          <span className="min-w-0 flex-1 truncate">
            {title} ({count})
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground motion-safe:transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="space-y-2">
        {children}
      </div>
    </section>
  );
}

type RecordRowOptions = {
  onOpen: (record: LocalRecord) => void;
  onDiscard?: (record: LocalRecord) => void;
  onRetry?: (record: LocalRecord) => void;
  tone?: "rose" | "amber" | "emerald";
  renderNote?: (record: LocalRecord) => string;
};

function RecordList({
  id,
  defaultOpen,
  title,
  records,
  forms,
  footer,
  grouped = false,
  ...row
}: RecordRowOptions & {
  footer?: React.ReactNode;
  id: string;
  defaultOpen?: boolean;
  title: string;
  records: LocalRecord[];
  forms: AssignedForm[];
  /** Une ligne par questionnaire (nombre de fiches) ; toucher la ligne affiche ses fiches. */
  grouped?: boolean;
}) {
  const titles = useMemo(() => new Map(forms.map((form) => [form.surveyId, form.title])), [forms]);
  const groups = useMemo(() => {
    const map = new Map<string, LocalRecord[]>();
    for (const record of records) map.set(record.surveyId, [...(map.get(record.surveyId) ?? []), record]);
    return Array.from(map.entries())
      .map(([surveyId, items]) => ({ surveyId, title: titles.get(surveyId) ?? tr("Questionnaire retiré", "Removed questionnaire"), items }))
      .toSorted((a, b) => a.title.localeCompare(b.title));
  }, [records, titles]);
  if (!records.length) return null;
  return (
    <PhoneSection id={id} title={title} count={records.length} defaultOpen={defaultOpen}>
      {grouped ? (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {groups.map((group) => (
            <RecordGroup key={group.surveyId} sectionId={id} surveyId={group.surveyId} title={group.title} records={group.items} {...row} />
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {records.map((record) => (
            <RecordRow key={record.id} record={record} surveyTitle={titles.get(record.surveyId) ?? record.surveyId} {...row} />
          ))}
        </ul>
      )}
      {footer}
    </PhoneSection>
  );
}

const GROUP_LIMIT = 50;

/** Un questionnaire et le nombre de ses fiches ; ouvert, la liste des fiches (choix gardé sur le téléphone). */
function RecordGroup({
  sectionId,
  surveyId,
  title,
  records,
  ...row
}: RecordRowOptions & { sectionId: string; surveyId: string; title: string; records: LocalRecord[] }) {
  const [open, setOpen] = usePersistentOpen(`collect-phone:${sectionId}:${surveyId}`, false);
  const bodyId = `phone-group-${sectionId}-${surveyId}`;
  const shown = records.slice(0, GROUP_LIMIT);
  return (
    <li>
      <button
        type="button"
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
      >
        <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</span>
        <Badge tone={row.tone === "emerald" ? "emerald" : row.tone === "rose" ? "rose" : "amber"} className="shrink-0">
          {tr(`${records.length} fiche(s)`, `${records.length} record(s)`)}
        </Badge>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground motion-safe:transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div id={bodyId} hidden={!open} className="border-t border-border bg-muted/30">
        <ul className="divide-y divide-border">
          {shown.map((record) => (
            <RecordRow key={record.id} record={record} {...row} />
          ))}
        </ul>
        {records.length > shown.length && (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            {tr(`… et ${records.length - shown.length} plus ancienne(s).`, `… and ${records.length - shown.length} older.`)}
          </p>
        )}
      </div>
    </li>
  );
}

function RecordRow({ record, surveyTitle, onOpen, onDiscard, onRetry, tone, renderNote }: RecordRowOptions & { record: LocalRecord; surveyTitle?: string }) {
  const patient = [record.answers._case_code, record.answers._case_label].filter((value) => typeof value === "string" && value).join(" · ");
  const preview = Object.entries(record.answers)
    .filter(([key]) => !isReservedKey(key))
    .map(([, value]) => value)
    .filter((value) => typeof value === "string" || typeof value === "number")
    .slice(0, 2)
    .join(" · ");
  return (
    <li className="flex items-center gap-2 pr-2">
      <button type="button" onClick={() => onOpen(record)} className="min-h-14 min-w-0 flex-1 px-4 py-2 text-left">
        <span className="block truncate text-sm font-semibold">{[patient, preview].filter(Boolean).join(" · ") || tr("(fiche vide)", "(empty record)")}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {surveyTitle ? `${surveyTitle} · ` : ""}
          {formatDateTime(record.updatedAt)}
          {record.serverStatus === "review" ? ` · ${tr("à vérifier par le superviseur", "to be reviewed by supervisor")}` : ""}
          {record.sentVersion ? ` · ${tr("correction d'une fiche envoyée", "correction of a sent record")}` : ""}
          {!record.sentVersion && (record.revision ?? 1) > 1 ? ` · ${tr(`corrigée (version ${record.revision})`, `corrected (version ${record.revision})`)}` : ""}
        </span>
        {renderNote && <span className={cn("block text-xs", tone === "rose" && "text-rose-700 dark:text-rose-400")}>{renderNote(record)}</span>}
      </button>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={() => onRetry(record)}>
          <RefreshCw className="size-4" />
          {tr("Réessayer", "Retry")}
        </Button>
      )}
      {onDiscard && !Object.keys(record.answers).some((key) => !isReservedKey(key)) && (
        <Button type="button" variant="ghost" size="sm" aria-label={tr("Abandonner ce brouillon vide", "Discard this empty draft")} onClick={() => onDiscard(record)}>
          <Trash2 className="size-4" />
        </Button>
      )}
    </li>
  );
}

const CAPTCHA_KEY = captchaSiteKey();

function SignIn({ onDone, pendingOnPhone, linkCode }: { onDone: () => Promise<void>; pendingOnPhone: number; linkCode: string | null }) {
  const captcha = useRef<HCaptcha>(null);
  // Mode cloud : la première connexion ouvre une session anonyme, protégée par hCaptcha s'il est réglé.
  const withCaptcha = Boolean(CAPTCHA_KEY) && fieldCloudEnabled();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [fromQr, setFromQr] = useState(false);

  async function connect(value: string) {
    setBusy(true);
    setError(null);
    try {
      let captchaToken: string | undefined;
      if (withCaptcha) {
        try {
          captchaToken = (await captcha.current?.execute({ async: true }))?.response;
        } catch (reason) {
          if (!isCaptchaCancelled(reason)) setError(errorText("captcha"));
          return;
        }
      }
      await signIn(value, captchaToken);
      await requestPersistentStorage();
      await onDone();
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : "network";
      setError(errorText(message.startsWith("http_") || message.includes("fetch") ? "network" : message));
    } finally {
      captcha.current?.resetCaptcha();
      setBusy(false);
    }
  }

  function applyScannedCode(value: string) {
    setScanning(false);
    setCode(value);
    setFromQr(true);
    void connect(value);
  }

  // Ouvert depuis le QR code (appareil photo du téléphone) : connexion directe.
  const usedLink = useRef<string | null>(null);
  useEffect(() => {
    if (!linkCode || usedLink.current === linkCode) return;
    usedLink.current = linkCode;
    queueMicrotask(() => applyScannedCode(linkCode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkCode]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    void connect(code);
  }

  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <BackBar logo={false} />
      <div className="flex items-center gap-3 pt-2">
        <LogoMark className="size-12 rounded-xl" />
        <div>
          <h1 className="text-xl font-semibold">{tr("Collecte Moko", "Moko collection")}</h1>
          <p className="text-sm text-muted-foreground">{tr("Application des enquêteurs", "Enumerator app")}</p>
        </div>
      </div>
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="access-code">{tr("Votre code d'accès", "Your access code")}</Label>
            <Input
              id="access-code"
              className="h-14 font-mono text-lg uppercase tracking-widest"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setFromQr(false);
              }}
              required
            />
            <p className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
              {fromQr && cleanAccessCode(code)
                ? tr("Code lu dans le QR code.", "Code read from the QR code.")
                : tr("Donné par votre superviseur. La première connexion demande du réseau.", "Given by your supervisor. The first sign-in needs network.")}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-400">
              {error}
            </p>
          )}
          <Button type="submit" variant="accent" className="h-12 w-full text-base" disabled={busy || code.replace(/\W/g, "").length < 12}>
            {busy ? <Loader2 className="size-5 animate-spin" /> : <KeyRound className="size-5" />}
            {tr("Se connecter", "Sign in")}
          </Button>
          <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
            <span className="h-px flex-1 bg-border" />
            {tr("ou", "or")}
            <span className="h-px flex-1 bg-border" />
          </div>
          <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={busy} onClick={() => setScanning(true)}>
            <ScanLine className="size-5" aria-hidden />
            {tr("Scanner un QR code", "Scan a QR code")}
          </Button>
          {withCaptcha && <HCaptcha ref={captcha} sitekey={CAPTCHA_KEY!} size="invisible" sentry={false} languageOverride={getLocale()} />}
        </form>
      </Card>
      {scanning && <QrScanner onCode={applyScannedCode} onClose={() => setScanning(false)} />}
      {pendingOnPhone > 0 && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
          {tr(
            `${pendingOnPhone} fiche(s) non envoyée(s) sont gardées sur ce téléphone. Leur enquêteur pourra les envoyer après sa connexion.`,
            `${pendingOnPhone} unsent record(s) are kept on this phone. Their enumerator can send them after signing in.`,
          )}
        </p>
      )}
    </div>
  );
}
