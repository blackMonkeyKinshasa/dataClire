"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Loader2, Rocket, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi, useCollectMode } from "@/components/collect/collect-api";
import { TeamsPanel } from "@/components/collect/teams-panel";
import { ReportsPanel } from "@/components/collect/reports-panel";
import { ZonesPanel } from "@/components/collect/zones-panel";
import { FollowUpPanel } from "@/components/collect/follow-up-panel";
import { isFollowUpEnabled } from "@/lib/collect/follow-up-mode";
import { FormEditor, problemMessage } from "@/components/collect/form-editor";
import { ImportQuestionsDialog } from "@/components/collect/import-questions-dialog";
import { statusLabel, statusTone } from "@/components/collect/surveys-card";
import { SubmissionsPanel } from "@/components/collect/submissions-panel";
import { checkForm, formSignature, type SurveyForm } from "@/lib/collect/form";
import type { Survey, SurveyStatus } from "@/lib/collect/types";
import { tr } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/utils";

type Tab = "form" | "data" | "teams" | "zones" | "follow" | "reports";

export function SurveyWorkspace({ surveyId, initialTab = "form" }: { surveyId: string; initialTab?: Tab }) {
  const adminApi = useAdminApi();
  // Équipes (plusieurs superviseurs par enquête) : comptes cloud seulement (ADR 0019).
  const cloud = useCollectMode() === "cloud";
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [draft, setDraft] = useState<SurveyForm | null>(null);
  const [saving, setSaving] = useState<"idle" | "pending" | "saving" | "error">("idle");
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const timer = useRef<number | null>(null);
  const pendingDraft = useRef<SurveyForm | null>(null);

  const load = useCallback(async () => {
    try {
      const { survey: loaded } = await adminApi<{ survey: Survey }>(`surveys/${surveyId}`);
      setSurvey(loaded);
      setDraft(loaded.draft);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    }
  }, [adminApi, surveyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const flush = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    const next = pendingDraft.current;
    if (!next) return true;
    pendingDraft.current = null;
    setSaving("saving");
    try {
      const { survey: saved } = await adminApi<{ survey: Survey }>(`surveys/${surveyId}`, { method: "PATCH", body: { draft: next } });
      setSurvey(saved);
      setSaving(pendingDraft.current ? "pending" : "idle");
      return true;
    } catch (error) {
      // On garde la modification en attente : rien n'est perdu, nouvel essai au prochain changement.
      pendingDraft.current = pendingDraft.current ?? next;
      setSaving("error");
      toast.error(apiErrorMessage(error));
      return false;
    }
  }, [adminApi, surveyId]);

  // Avertit avant de quitter la page si une modification n'est pas encore enregistrée.
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (pendingDraft.current) event.preventDefault();
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);

  function changeDraft(next: SurveyForm) {
    setDraft(next);
    pendingDraft.current = next;
    setSaving("pending");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
  }

  const problems = useMemo(() => (draft ? checkForm(draft) : []), [draft]);
  const publishedNames = useMemo(
    () => new Set((survey?.versions ?? []).flatMap((version) => version.form.questions.map((question) => question.name))),
    [survey],
  );
  const latest = survey?.versions.at(-1);
  const changed = !!draft && (!latest || formSignature(latest.form) !== formSignature(draft));

  async function saveMeta(patch: { title?: string; description?: string; status?: SurveyStatus }) {
    try {
      const { survey: saved } = await adminApi<{ survey: Survey }>(`surveys/${surveyId}`, { method: "PATCH", body: patch });
      setSurvey(saved);
      return true;
    } catch (error) {
      toast.error(apiErrorMessage(error));
      return false;
    }
  }

  async function publish() {
    if (!(await flush())) return;
    const nextVersion = (latest?.version ?? 0) + 1;
    const ok = await confirm({
      title: tr(`Publier la version ${nextVersion} ?`, `Publish version ${nextVersion}?`),
      body: (
        <>
          <p>
            {tr(
              "Les téléphones des enquêteurs recevront ce questionnaire à leur prochaine connexion. Une version publiée ne change plus : pour corriger, modifiez puis publiez une nouvelle version.",
              "Enumerators' phones will get this questionnaire at their next connection. A published version never changes: to fix something, edit and publish a new version.",
            )}
          </p>
          {latest && (
            <p>
              {tr(
                "Les fiches déjà commencées sur l'ancienne version restent valables et seront reçues normalement.",
                "Records already started on the old version stay valid and will be received normally.",
              )}
            </p>
          )}
        </>
      ),
      confirmLabel: tr("Publier", "Publish"),
    });
    if (!ok) return;
    setBusy(true);
    try {
      const { survey: saved } = await adminApi<{ survey: Survey }>(`surveys/${surveyId}/publish`, { body: {} });
      setSurvey(saved);
      toast.success(tr(`Version ${nextVersion} publiée.`, `Version ${nextVersion} published.`));
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: SurveyStatus) {
    if (status === "closed") {
      const ok = await confirm({
        title: tr("Fermer la collecte ?", "Close collection?"),
        body: tr(
          "Les enquêteurs ne verront plus ce questionnaire pour de nouvelles fiches. Les fiches déjà saisies sur les téléphones arriveront quand même (marquées « à vérifier »). Vous pourrez rouvrir.",
          "Enumerators will no longer see this questionnaire for new records. Records already entered on phones will still arrive (marked “to review”). You can reopen.",
        ),
        confirmLabel: tr("Fermer la collecte", "Close collection"),
      });
      if (!ok) return;
    }
    if (await saveMeta({ status })) toast.success(status === "open" ? tr("Collecte ouverte.", "Collection open.") : tr("Collecte fermée.", "Collection closed."));
  }

  if (!survey || !draft) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/app/collect" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          {tr("Toutes les enquêtes", "All surveys")}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone(survey.status)}>{statusLabel(survey.status)}</Badge>
          {latest && (
            <span className="text-xs text-muted-foreground">
              v{latest.version} · {formatDateTime(latest.publishedAt)}
            </span>
          )}
          <SaveIndicator state={saving} />
        </div>
      </div>

      <Card className="grid gap-3 p-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="survey-title">{tr("Titre de l'enquête", "Survey title")}</Label>
          <Input
            id="survey-title"
            defaultValue={survey.title}
            onBlur={(e) => {
              if (e.target.value.trim() && e.target.value !== survey.title) void saveMeta({ title: e.target.value });
            }}
          />
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:justify-end">
          <Button type="button" variant="accent" disabled={busy || !changed || problems.length > 0} onClick={() => void publish()}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Rocket className="size-4" />}
            {tr(`Publier la version ${(latest?.version ?? 0) + 1}`, `Publish version ${(latest?.version ?? 0) + 1}`)}
          </Button>
          {latest && survey.status !== "open" && (
            <Button type="button" variant="outline" onClick={() => void setStatus("open")}>
              {tr("Ouvrir la collecte", "Open collection")}
            </Button>
          )}
          {survey.status === "open" && (
            <Button type="button" variant="outline" onClick={() => void setStatus("closed")}>
              {tr("Fermer la collecte", "Close collection")}
            </Button>
          )}
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="survey-description">{tr("Consignes pour les enquêteurs (facultatif)", "Instructions for enumerators (optional)")}</Label>
          <Textarea
            id="survey-description"
            className="min-h-16"
            defaultValue={survey.description}
            onBlur={(e) => {
              if (e.target.value !== survey.description) void saveMeta({ description: e.target.value });
            }}
          />
        </div>
        {!changed && latest && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-700 sm:col-span-2 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5" aria-hidden />
            {tr("Le questionnaire publié est à jour.", "The published questionnaire is up to date.")}
          </p>
        )}
        {problems.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs sm:col-span-2" role="status">
            <p className="font-semibold">{tr("À corriger avant de publier :", "To fix before publishing:")}</p>
            <ul className="mt-1 list-disc pl-4">
              {problems.slice(0, 8).map((problem, index) => (
                <li key={index}>{problemMessage(problem)}</li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border">
        <div role="tablist" aria-label={tr("Sections de l'enquête", "Survey sections")} className="flex max-w-full gap-1 overflow-x-auto">
          {(
            [
              ["form", tr(`Questionnaire (${draft.questions.length})`, `Questionnaire (${draft.questions.length})`)],
              ["data", tr("Données reçues", "Received data")],
              ...(cloud
                ? [
                    ["teams", tr("Équipes", "Teams")],
                    ["zones", tr("Zones", "Areas")],
                    ...(isFollowUpEnabled() ? [["follow", tr("Suivi", "Follow-up")]] : []),
                    ["reports", tr("Signalements", "Reports")],
                  ]
                : []),
            ] as Array<[Tab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                if (id !== "form") void flush();
                setTab(id);
              }}
              className={cn(
                "-mb-px min-h-11 shrink-0 border-b-2 px-4 text-sm font-semibold whitespace-nowrap",
                tab === id ? "border-cyan-600 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "form" && (
          <Button type="button" variant="outline" size="sm" className="mb-1.5" onClick={() => setImporting(true)}>
            <FileSpreadsheet className="size-4" />
            {tr("Importer des questions", "Import questions")}
          </Button>
        )}
      </div>

      {tab === "form" ? (
        <FormEditor form={draft} onChange={changeDraft} problems={problems} readOnlyNames={publishedNames} />
      ) : tab === "teams" ? (
        <TeamsPanel surveyId={surveyId} />
      ) : tab === "zones" ? (
        <ZonesPanel surveyId={surveyId} questions={draft.questions} />
      ) : tab === "follow" ? (
        <FollowUpPanel surveyId={surveyId} questions={draft.questions} />
      ) : tab === "reports" ? (
        <ReportsPanel surveyId={surveyId} />
      ) : (
        <SubmissionsPanel surveyId={surveyId} />
      )}
      {importing && (
        <ImportQuestionsDialog
          surveyId={surveyId}
          current={draft}
          onClose={() => setImporting(false)}
          onImport={({ form, added, renamed }) => {
            setImporting(false);
            changeDraft(form);
            toast.success(
              tr(`${added} question${added > 1 ? "s" : ""} importée${added > 1 ? "s" : ""} : modifiables ci-dessous.`, `${added} question${added > 1 ? "s" : ""} imported: editable below.`),
              renamed ? { description: tr(`${renamed} nom(s) de variable déjà pris ont reçu un suffixe.`, `${renamed} variable name(s) already taken got a suffix.`) } : undefined,
            );
          }}
        />
      )}
      {confirmDialog}
    </div>
  );
}

function SaveIndicator({ state }: { state: "idle" | "pending" | "saving" | "error" }) {
  if (state === "idle")
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Save className="size-3.5" aria-hidden />
        {tr("Brouillon enregistré", "Draft saved")}
      </span>
    );
  if (state === "error")
    return <span className="text-xs text-rose-700 dark:text-rose-400">{tr("Non enregistré — nouvel essai à la prochaine modification", "Not saved — will retry on next change")}</span>;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" aria-hidden />
      {tr("Enregistrement…", "Saving…")}
    </span>
  );
}
