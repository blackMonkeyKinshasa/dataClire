"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, MessageSquareWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QuestionInput } from "@/components/collect/field/question-input";
import { QuestionBadges } from "@/components/collect/field/record-filler";
import { putQuery, type LocalQuery } from "@/lib/collect/client/db";
import { answerText, checkAnswer, issueMessage, sameAnswer, type Answer, type Question } from "@/lib/collect/form";
import { getLocale, tr } from "@/lib/i18n";
import { formatDateTime } from "@/lib/utils";

/**
 * Demande de correction : seules les questions signalées se modifient ; l'enquêteur
 * peut aussi confirmer la valeur avec une note. Tout est gardé sur le téléphone à
 * chaque changement ; la correction part au prochain « Envoyer ».
 */
export function CorrectionFiller({ initial, onExit, onSaved }: { initial: LocalQuery; onExit: () => void; onSaved: () => void }) {
  const [query, setQuery] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const locale = getLocale();
  const flagged = useMemo(
    () => query.fields.map((name) => query.questions.find((question) => question.name === name)).filter((question): question is Question => !!question),
    [query.fields, query.questions],
  );
  const others = useMemo(() => query.questions.filter((question) => question.type !== "note" && !query.fields.includes(question.name)), [query.fields, query.questions]);

  async function persist(next: LocalQuery) {
    setQuery(next);
    try {
      await putQuery(next);
    } catch {
      setError(tr("Impossible d'écrire sur le téléphone (stockage plein ?).", "Cannot write on the phone (storage full?)."));
    }
  }

  function setValue(question: Question, value: Answer) {
    const corrections = { ...query.corrections };
    if (sameAnswer(value, query.answers[question.name])) delete corrections[question.name];
    else corrections[question.name] = value;
    setError(null);
    void persist({ ...query, corrections, status: "todo", updatedAt: new Date().toISOString() });
  }

  async function save() {
    for (const question of flagged) {
      if (!(question.name in query.corrections)) continue;
      const issue = checkAnswer(question, query.corrections[question.name]);
      if (issue) {
        setError(`${question.label} : ${issueMessage(issue, question, locale)}`);
        return;
      }
    }
    if (!Object.keys(query.corrections).length && !query.note.trim()) {
      setError(tr("Modifiez une valeur, ou expliquez dans la note pourquoi elle est juste.", "Change a value, or explain in the note why it is right."));
      return;
    }
    await persist({ ...query, status: "ready", updatedAt: new Date().toISOString(), lastError: undefined });
    onSaved();
  }

  // Bouton « retour » du téléphone : revient à l'accueil (tout est déjà enregistré).
  useEffect(() => {
    window.history.pushState({ dcCorrection: true }, "");
    window.addEventListener("popstate", onExit);
    return () => window.removeEventListener("popstate", onExit);
  }, [onExit]);

  return (
    <div className="@container mx-auto flex min-h-dvh w-full max-w-xl flex-col overflow-x-clip md:max-w-3xl">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-3 backdrop-blur">
        <Button type="button" variant="ghost" size="sm" onClick={onExit} aria-label={tr("Retour à l'accueil", "Back to home")}>
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{tr("Correction demandée", "Correction requested")}</h1>
          <p className="truncate text-xs text-muted-foreground">{query.surveyTitle}</p>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-4 p-4">
        <Card className="space-y-1.5 border-amber-500/40 bg-amber-500/5 p-4 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
            <MessageSquareWarning className="size-4 shrink-0" aria-hidden />
            {tr("Message du superviseur", "Message from the supervisor")}
          </p>
          <p className="whitespace-pre-wrap" data-testid="query-message">{query.message}</p>
          <p className="text-xs text-muted-foreground">
            {tr("Fiche saisie", "Record entered")}
            {query.enteredBy ? ` ${tr("par", "by")} ${query.enteredBy}` : ""}
            {query.completedAt ? ` ${tr("le", "on")} ${formatDateTime(query.completedAt)}` : ""}
          </p>
        </Card>

        {flagged.map((question) => {
          const original = query.answers[question.name];
          const value = question.name in query.corrections ? query.corrections[question.name] : original;
          const changed = question.name in query.corrections;
          return (
            <div key={question.name} className="space-y-2 rounded-xl border border-l-4 border-question-border border-l-question-accent bg-question p-4" data-testid="question-card">
              <QuestionBadges question={question} />
              <h2 id={`field-${question.name}-label`} className="text-lg font-semibold leading-snug">
                <label htmlFor={`field-${question.name}`}>{question.label}</label>
              </h2>
              <p className="text-sm text-muted-foreground">
                {tr("Valeur enregistrée :", "Recorded value:")}{" "}
                <span className={changed ? "font-mono line-through" : "font-mono font-semibold text-foreground"}>
                  {answerText(original, question) || tr("(vide)", "(empty)")}
                </span>
              </p>
              {question.hint && (
                <p id={`field-${question.name}-hint`} className="text-sm text-muted-foreground">
                  {question.hint}
                </p>
              )}
              <fieldset className="w-full min-w-0">
                <QuestionInput question={question} value={value ?? undefined} onChange={(next) => setValue(question, next)} describedBy={question.hint ? `field-${question.name}-hint` : undefined} />
              </fieldset>
            </div>
          );
        })}

        <div className="space-y-1.5">
          <label htmlFor="correction-note" className="text-sm font-semibold">
            {tr("Note pour le superviseur", "Note for the supervisor")}
          </label>
          <p id="correction-note-hint" className="text-xs text-muted-foreground">
            {tr("Facultative si vous corrigez ; obligatoire si la valeur était juste.", "Optional if you correct; required if the value was right.")}
          </p>
          <textarea
            id="correction-note"
            aria-describedby="correction-note-hint"
            maxLength={1000}
            className="box-border block min-h-24 w-full min-w-0 max-w-full resize-y rounded-lg border border-input bg-card px-4 py-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={query.note}
            onChange={(event) => void persist({ ...query, note: event.target.value, status: "todo", updatedAt: new Date().toISOString() })}
          />
        </div>

        {others.length > 0 && (
          <details className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold">{tr("Voir le reste de la fiche", "See the rest of the record")}</summary>
            <dl className="mt-3 space-y-2">
              {others.map((question) => (
                <div key={question.name}>
                  <dt className="text-xs text-muted-foreground">{question.label}</dt>
                  <dd className="font-mono">{answerText(query.answers[question.name], question) || "—"}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
            {error}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-border bg-background/95 p-4 backdrop-blur">
        <Button type="button" variant="accent" className="h-12 w-full text-base" onClick={() => void save()}>
          <Check className="size-5" />
          {tr("Enregistrer la correction", "Save the correction")}
        </Button>
      </div>
    </div>
  );
}
