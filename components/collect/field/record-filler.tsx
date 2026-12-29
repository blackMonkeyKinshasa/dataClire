"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FilePenLine, HeartPulse, ListChecks, Lock, RotateCcw, Send, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import {
  answerText,
  checkAnswer,
  isMediaType,
  checkSubmission,
  cleanAnswers,
  issueMessage,
  visibleQuestions,
  type Answer,
  type Question,
} from "@/lib/collect/form";
import { putRecord, type LocalRecord } from "@/lib/collect/client/db";
import { finalise } from "@/lib/collect/client/sync";
import type { AssignedForm } from "@/lib/collect/types";
import { getLocale, tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { QuestionInput } from "@/components/collect/field/question-input";
import { lastValuesText } from "@/components/collect/field/case-picker";

/**
 * Saisie d'une fiche, une question par écran. Chaque réponse est écrite sur le
 * téléphone dès qu'elle change : une batterie vide ou un appel ne fait rien perdre.
 */
export function RecordFiller({
  form,
  initial,
  onExit,
  onFinished,
  onResend,
  onCorrect,
  onCancelCorrection,
}: {
  form: AssignedForm;
  initial: LocalRecord;
  onExit: () => void;
  onFinished: (record: LocalRecord) => void;
  /** Fiche envoyée : la renvoyer telle quelle (ADR 0030). */
  onResend?: (record: LocalRecord) => void;
  /** Fiche envoyée : la rouvrir pour la corriger, puis la renvoyer. */
  onCorrect?: (record: LocalRecord) => void;
  /** Correction en cours : revenir à la version confirmée par le serveur. */
  onCancelCorrection?: (record: LocalRecord) => void;
}) {
  const [record, setRecord] = useState(initial);
  const [position, setPosition] = useState(Math.max(0, initial.position ?? 0));
  const [showList, setShowList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const readOnly = record.status === "sent";
  const locale = getLocale() === "en" ? "en" : "fr";
  const writes = useRef(Promise.resolve());

  const visible = useMemo(() => visibleQuestions(form.form, record.answers), [form.form, record.answers]);
  const atSummary = position >= visible.length;
  const question: Question | undefined = visible[Math.min(position, visible.length - 1)];
  const answerable = visible.filter((item) => item.type !== "note");

  // Écritures dans l'ordre (jamais une ancienne version par-dessus une plus récente).
  function persist(next: LocalRecord) {
    writes.current = writes.current
      .then(() => putRecord(next))
      .then(() => setSaveError(false))
      .catch(() => setSaveError(true));
    return writes.current;
  }

  function setAnswer(value: Answer) {
    if (!question || readOnly) return;
    const next: LocalRecord = {
      ...record,
      answers: { ...record.answers, [question.name]: value },
      updatedAt: new Date().toISOString(),
      position,
      // Modifier une fiche « prête » la remet en brouillon (elle sera re-terminée).
      status: record.status === "ready" || record.status === "rejected" ? "draft" : record.status,
      checksum: undefined,
      completedAt: undefined,
    };
    setRecord(next);
    setError(null);
    void persist(next);
  }

  function go(next: number) {
    setError(null);
    setPosition(next);
    if (!readOnly) void persist({ ...record, position: next });
    window.scrollTo({ top: 0 });
  }

  function nextQuestion() {
    if (question && !readOnly) {
      const issue = checkAnswer(question, record.answers[question.name]);
      if (issue) {
        setError(issueMessage(issue, question, locale));
        return;
      }
    }
    go(position + 1);
  }

  async function finish() {
    const answers = cleanAnswers(form.form, record.answers);
    const issues = checkSubmission(form.form, answers);
    if (issues.length) {
      const index = visible.findIndex((item) => item.name === issues[0].question);
      if (index >= 0) {
        go(index);
        const target = visible[index];
        if (issues[0].issue !== "unknown_question") setError(issueMessage(issues[0].issue, target, locale));
      }
      return;
    }
    const done = finalise({ ...record, answers, position: 0 });
    setRecord(done);
    await persist(done);
    onFinished(done);
  }

  // Bouton « retour » du téléphone : revient à l'accueil (la fiche est déjà enregistrée) au lieu de quitter l'application.
  useEffect(() => {
    window.history.pushState({ dcFiller: true }, "");
    function onPop() {
      onExit();
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [onExit]);

  const answered = answerable.filter((item) => {
    const value = record.answers[item.name];
    return !(value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length));
  }).length;
  const progress = answerable.length ? Math.round((answered / answerable.length) * 100) : 0;

  return (
    <div className="@container mx-auto flex min-h-dvh w-full max-w-xl flex-col overflow-x-clip md:max-w-3xl">
      <div className="sticky top-0 z-10 space-y-2 border-b border-border bg-background/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onExit} aria-label={tr("Retour à l'accueil", "Back to home")}>
            <ArrowLeft className="size-4" />
          </Button>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{form.title}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setShowList((value) => !value)} aria-expanded={showList}>
            <ListChecks className="size-4" />
            {tr("Questions", "Questions")}
          </Button>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-cyan-600 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <p className="text-xs text-muted-foreground">
          {tr(`${answered} / ${answerable.length} réponses`, `${answered} / ${answerable.length} answers`)} · v{record.version}
          {readOnly && (
            <span className="ml-2 inline-flex items-center gap-1">
              <Lock className="size-3" aria-hidden />
              {tr("envoyée : lecture seule", "sent: read only")}
            </span>
          )}
          {saveError && <span className="ml-2 font-semibold text-rose-700 dark:text-rose-400">{tr("Écriture impossible sur le téléphone !", "Cannot write on the phone!")}</span>}
        </p>
        {typeof record.answers._case === "string" && <PatientBanner form={form} answers={record.answers} />}
        {record.sentVersion && !readOnly && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs" data-testid="correction-banner">
            <FilePenLine className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            <span className="min-w-0 flex-1">
              {tr(
                "Correction d'une fiche déjà envoyée : elle remplacera la version reçue (pas de doublon).",
                "Correcting a record already sent: it will replace the received version (no duplicate).",
              )}
            </span>
            {onCancelCorrection && (
              <Button type="button" variant="ghost" size="sm" onClick={() => onCancelCorrection(record)}>
                <Undo2 className="size-4" />
                {tr("Annuler la correction", "Cancel the correction")}
              </Button>
            )}
          </div>
        )}
      </div>

      {showList ? (
        <ol className="flex-1 space-y-1 p-4">
          {visible.map((item, index) => {
            const value = record.answers[item.name];
            const has = !(value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length));
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setShowList(false);
                    go(index);
                  }}
                  className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-muted", index === position && "bg-muted")}
                >
                  <span className={cn("size-2.5 shrink-0 rounded-full", item.type === "note" ? "bg-muted-foreground/40" : has ? "bg-emerald-500" : item.required ? "bg-amber-500" : "bg-border")} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : atSummary ? (
        <div className="min-w-0 flex-1 space-y-4 p-4">
          <h2 className="text-xl font-semibold">{readOnly ? tr("Fiche envoyée", "Record sent") : tr("Fin de la fiche", "End of the record")}</h2>
          <p className="text-sm text-muted-foreground">
            {readOnly
              ? tr(
                  "Cette fiche a été reçue par le serveur. En cas d'erreur ou d'anomalie, vous pouvez la renvoyer telle quelle, ou la corriger puis la renvoyer : le serveur garde une seule fiche et conserve l'ancienne version.",
                  "This record was received by the server. In case of error or anomaly, you can send it again as is, or correct it then send it again: the server keeps a single record and preserves the old version.",
                )
              : tr(
                  "Vérifiez les réponses avec « Questions » si besoin, puis terminez. La fiche ne part que lorsque vous appuyez sur « Envoyer » : vous pouvez encore la rouvrir et la corriger. Elle reste sur le téléphone jusqu'à la confirmation du serveur.",
                  "Check answers with “Questions” if needed, then finish. The record is only sent when you tap “Send”: you can still reopen and fix it. It stays on the phone until the server confirms.",
                )}
          </p>
          {readOnly && (record.revision ?? 1) > 1 && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <RotateCcw className="size-3.5" aria-hidden />
              {tr(`Corrigée et renvoyée : version ${record.revision} sur le serveur.`, `Corrected and sent again: version ${record.revision} on the server.`)}
            </p>
          )}
          {readOnly && (onResend || onCorrect) && (
            <div className="flex flex-wrap gap-2" data-testid="resend-actions">
              {onCorrect && (
                <Button type="button" variant="outline" className="min-h-11" onClick={() => onCorrect(record)}>
                  <FilePenLine className="size-4" />
                  {tr("Corriger puis renvoyer", "Correct then send again")}
                </Button>
              )}
              {onResend && (
                <Button type="button" variant="outline" className="min-h-11" onClick={() => onResend(record)}>
                  <Send className="size-4" />
                  {tr("Renvoyer telle quelle", "Send again as is")}
                </Button>
              )}
            </div>
          )}
          <dl className="divide-y divide-border rounded-lg border border-border text-sm">
            {answerable.map((item) => {
              const value = record.answers[item.name];
              const shown =
                value === null || value === undefined
                  ? "—"
                  : isMediaType(item.type)
                    ? answerText(value, item)
                  : Array.isArray(value)
                    ? value.map((code) => item.choices?.find((choice) => choice.value === code)?.label ?? code).join(", ")
                    : typeof value === "object"
                      ? `${value.lat}, ${value.lng}`
                      : item.choices?.find((choice) => choice.value === value)?.label ?? `${value}${item.unit ? ` ${item.unit}` : ""}`;
              return (
                <div key={item.id} className="grid grid-cols-[1fr_auto] gap-3 px-3 py-2">
                  <dt className="text-muted-foreground">{item.label}</dt>
                  <dd className="text-right font-semibold">{shown}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      ) : question ? (
        <div className="min-w-0 flex-1 p-4">
          <div className="space-y-4 rounded-xl border border-l-4 border-question-border border-l-question-accent bg-question p-4" data-testid="question-card">
          <p className="text-xs font-semibold text-muted-foreground">
            {tr(`Question ${position + 1} sur ${visible.length}`, `Question ${position + 1} of ${visible.length}`)}
          </p>
          <QuestionBadges question={question} />
          <h2 id={`field-${question.name}-label`} className="text-lg font-semibold leading-snug">
            <label htmlFor={`field-${question.name}`}>{question.label}</label>
          </h2>
          {question.hint && (
            <p id={`field-${question.name}-hint`} className="text-sm text-muted-foreground">
              {question.hint}
            </p>
          )}
          <fieldset disabled={readOnly} className="w-full min-w-0">
            <QuestionInput
              question={question}
              value={record.answers[question.name]}
              onChange={setAnswer}
              describedBy={question.hint ? `field-${question.name}-hint` : undefined}
              recordId={record.id}
            />
          </fieldset>
          {error && (
            <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
              {error}
            </p>
          )}
          </div>
        </div>
      ) : null}

      {!showList && (
        <div className="sticky bottom-0 flex gap-2 border-t border-border bg-background/95 p-3 backdrop-blur">
          <Button type="button" variant="outline" className="h-14 flex-1 text-base" disabled={position === 0} onClick={() => go(Math.max(0, Math.min(position, visible.length) - 1))}>
            <ArrowLeft className="size-5" />
            {tr("Précédente", "Previous")}
          </Button>
          {atSummary ? (
            readOnly ? (
              <Button type="button" variant="accent" className="h-14 flex-1 text-base" onClick={onExit}>
                {tr("Fermer", "Close")}
              </Button>
            ) : (
              <Button type="button" variant="accent" className="h-14 flex-1 text-base" onClick={() => void finish()}>
                <Check className="size-5" />
                {tr("Terminer la fiche", "Finish the record")}
              </Button>
            )
          ) : (
            <Button type="button" variant="accent" className="h-14 flex-1 text-base" onClick={nextQuestion}>
              {tr("Suivante", "Next")}
              <ArrowRight className="size-5" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function formatBound(question: Question, value: number | string) {
  if (question.type !== "date" || typeof value !== "string") return `${value}${question.unit ? ` ${question.unit}` : ""}`;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
}

/** Contraintes de la question, en badges au-dessus de l'intitulé (au lieu d'un astérisque). */
export function QuestionBadges({ question }: { question: Question }) {
  if (question.type === "note") return null;
  const min = question.min ?? null;
  const max = question.max ?? null;
  const hasMin = min !== null && min !== "";
  const hasMax = max !== null && max !== "";
  const badges: { key: string; tone: "rose" | "cyan" | "slate"; text: string }[] = [];
  if (question.required) badges.push({ key: "required", tone: "rose", text: tr("Obligatoire", "Required") });
  if (hasMin && hasMax) {
    badges.push({ key: "range", tone: "cyan", text: tr(`Entre ${formatBound(question, min)} et ${formatBound(question, max)}`, `Between ${formatBound(question, min)} and ${formatBound(question, max)}`) });
  } else if (hasMin) {
    badges.push({ key: "min", tone: "cyan", text: tr(`Minimum ${formatBound(question, min)}`, `Minimum ${formatBound(question, min)}`) });
  } else if (hasMax) {
    badges.push({ key: "max", tone: "cyan", text: tr(`Maximum ${formatBound(question, max)}`, `Maximum ${formatBound(question, max)}`) });
  }
  if (question.type === "integer") badges.push({ key: "integer", tone: "slate", text: tr("Nombre entier", "Whole number") });
  if (question.type === "select_multiple") badges.push({ key: "multiple", tone: "slate", text: tr("Plusieurs réponses possibles", "Several answers allowed") });
  if (!badges.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={tr("Contraintes de la question", "Question constraints")}>
      {badges.map((badge) => (
        <li key={badge.key}>
          <Badge tone={badge.tone}>{badge.text}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Suivi de patients (ADR 0035) : le patient de la visite et ses dernières valeurs connues. */
function PatientBanner({ form, answers }: { form: AssignedForm; answers: LocalRecord["answers"] }) {
  const known = form.followUp?.cases.find((item) => item.id === answers._case);
  const name = typeof answers._case_code === "string" ? [answers._case_code, answers._case_label].filter(Boolean).join(" · ") : String(answers._case_label ?? "");
  const last = known ? lastValuesText(form, known.lastValues) : "";
  return (
    <div className="flex items-start gap-2 rounded-lg border border-cyan-600/30 bg-cyan-600/5 px-3 py-2 text-xs" data-testid="patient-banner">
      <HeartPulse className="mt-0.5 size-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden />
      <span className="min-w-0">
        <span className="block font-semibold">
          {tr("Patient :", "Patient:")} {name || "—"}
          {typeof answers._case_code === "string" && !known && ` (${tr("nouveau", "new")})`}
        </span>
        {known?.lastVisit && (
          <span className="block text-muted-foreground">
            {tr(`Dernière visite le ${new Date(`${known.lastVisit}T12:00:00Z`).toLocaleDateString()}`, `Last visit on ${new Date(`${known.lastVisit}T12:00:00Z`).toLocaleDateString()}`)}
            {last && ` : ${last}`}
          </span>
        )}
      </span>
    </div>
  );
}
