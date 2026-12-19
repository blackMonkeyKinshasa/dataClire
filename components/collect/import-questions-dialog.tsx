"use client";

import { useEffect, useId, useState } from "react";
import { CloudDownload, Database, Download, FileSpreadsheet, FileUp, Loader2, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { useAdminApi } from "@/components/collect/collect-api";
import { typeLabel } from "@/components/collect/form-editor";
import { RemoteSource, type RemoteSelection } from "@/components/onboarding/remote-source";
import { CONNECTOR_ERROR_FR, ConnectorRequestError, fetchRemoteFormDefinition, type ConnectorProvider } from "@/lib/connectors/client";
import type { SurveySummary } from "@/components/collect/surveys-card";
import type { ImportResult, ImportSource } from "@/lib/collect/import-questions";
import type { SurveyForm } from "@/lib/collect/form";
import type { Survey } from "@/lib/collect/types";
import { tr } from "@/lib/i18n";
import { useAppStore } from "@/lib/store/app-store";
import { cn } from "@/lib/utils";

type From = "file" | "survey" | "project" | "remote";

/** Le module d'import (SheetJS compris) n'est chargé qu'à l'ouverture d'un fichier. */
const loadImport = () => import("@/lib/collect/import-questions");

function sourceLabel(source: ImportSource) {
  const labels: Record<ImportSource, () => string> = {
    xlsform: () => tr("XLSForm (ODK, KoboToolbox…)", "XLSForm (ODK, KoboToolbox…)"),
    list: () => tr("liste de questions", "question list"),
    dataset: () => tr("colonnes d'un fichier de données", "columns of a data file"),
    codebook: () => tr("dictionnaire des variables du projet", "project codebook"),
    survey: () => tr("autre questionnaire", "other questionnaire"),
  };
  return labels[source]();
}

/**
 * Importer des questions dans le brouillon : fichier (XLSForm, liste CSV/Excel,
 * jeu de données), autre questionnaire, ou base d'un projet. Les questions
 * arrivent dans l'éditeur et se modifient comme les autres.
 */
export function ImportQuestionsDialog({
  surveyId,
  current,
  onImport,
  onClose,
}: {
  surveyId: string;
  current: SurveyForm;
  onImport: (result: { form: SurveyForm; added: number; renamed: number }) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const adminApi = useAdminApi();
  const projects = useAppStore((state) => state.projects);
  const withCodebook = projects.filter((project) => project.codebook.length > 0);
  const [from, setFrom] = useState<From>("file");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [surveys, setSurveys] = useState<SurveySummary[] | null>(null);
  const [provider, setProvider] = useState<ConnectorProvider>("kobo");
  const [remote, setRemote] = useState<RemoteSelection | null>(null);

  useEffect(() => {
    if (from !== "survey" || surveys) return;
    let live = true;
    adminApi<{ surveys: SurveySummary[] }>("surveys")
      .then(({ surveys: list }) => {
        if (live) setSurveys(list.filter((survey) => survey.id !== surveyId));
      })
      .catch((err: unknown) => {
        if (live) setError(apiErrorMessage(err));
      });
    return () => {
      live = false;
    };
  }, [adminApi, from, surveyId, surveys]);

  function choose(next: From) {
    setFrom(next);
    setResult(null);
    setError(null);
  }

  async function run(task: () => Promise<ImportResult>) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const next = await task();
      if (!next.questions.length) setError(next.warnings[0] ?? tr("Aucune question trouvée.", "No question found."));
      else setResult(next);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tr("Fichier illisible.", "Unreadable file."));
    } finally {
      setBusy(false);
    }
  }

  async function downloadTemplate() {
    const { questionTemplateCsv } = await loadImport();
    // BOM : Excel ouvre ainsi le CSV en UTF-8 (accents intacts).
    const url = URL.createObjectURL(
      new Blob(["﻿", questionTemplateCsv()], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "modele-questions-dataclira.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function confirm() {
    if (!result) return;
    const { mergeImported } = await loadImport();
    const merged = mergeImported(current, result.questions, mode);
    onImport({ ...merged, added: result.questions.length });
  }

  const tabs: Array<[From, string, typeof FileUp]> = [
    ["file", tr("Fichier", "File"), FileUp],
    ["survey", tr("Autre questionnaire", "Other questionnaire"), ListChecks],
    ["project", tr("Base d'un projet", "Project database"), Database],
    ["remote", tr("Kobo / ODK", "Kobo / ODK"), CloudDownload],
  ];

  async function readRemote(selection: RemoteSelection) {
    await run(async () => {
      try {
        const sheets = await fetchRemoteFormDefinition(provider, selection.access, selection.form.id);
        return (await loadImport()).questionsFromSheets(sheets);
      } catch (caught) {
        if (caught instanceof ConnectorRequestError) throw new Error(CONNECTOR_ERROR_FR[caught.message] ?? CONNECTOR_ERROR_FR.upstream);
        throw caught;
      }
    });
  }

  return (
    <Modal labelledBy={`${ids}-title`} onDismiss={onClose}>
      <Card className="flex max-h-[min(44rem,calc(100dvh-2rem))] w-[min(40rem,calc(100vw-2rem))] flex-col gap-4 overflow-y-auto p-5 shadow-2xl">
        <div>
          <h1 id={`${ids}-title`} className="flex items-center gap-2 text-base font-semibold">
            <FileSpreadsheet className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
            {tr("Importer des questions", "Import questions")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "Les questions importées rejoignent le brouillon : vous pourrez tout modifier avant de publier.",
              "Imported questions join the draft: you can edit everything before publishing.",
            )}
          </p>
        </div>

        <div role="radiogroup" aria-label={tr("Source des questions", "Question source")} className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:grid-cols-4">
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={from === id}
              onClick={() => choose(id)}
              className={cn(
                "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium",
                from === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        {from === "file" && (
          <div className="space-y-2">
            <Label htmlFor={`${ids}-file`}>{tr("Fichier CSV, Excel ou ODS", "CSV, Excel or ODS file")}</Label>
            <input
              id={`${ids}-file`}
              type="file"
              accept=".xlsx,.xls,.ods,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet"
              disabled={busy}
              data-autofocus
              className="block w-full rounded-lg border border-input bg-background text-sm file:mr-3 file:min-h-10 file:border-0 file:bg-cyan-600 file:px-4 file:font-medium file:text-white"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void run(async () => {
                  const io = await loadImport();
                  return io.questionsFromSheets(await io.readSheets(file));
                });
              }}
            />
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
              <li>
                {tr(
                  "XLSForm exporté d'ODK, KoboToolbox ou SurveyCTO (feuilles survey et choices) ;",
                  "XLSForm exported from ODK, KoboToolbox or SurveyCTO (survey and choices sheets);",
                )}
              </li>
              <li>
                {tr(
                  "liste de questions : une ligne par question, colonnes label, type, choices (« 1=Oui;2=Non »)… ;",
                  "question list: one row per question, columns label, type, choices (“1=Yes;2=No”)…;",
                )}
              </li>
              <li>
                {tr(
                  "fichier de données d'une autre base : une question par colonne, type et réponses déduits.",
                  "data file from another database: one question per column, type and answers inferred.",
                )}
              </li>
            </ul>
            <Button type="button" variant="ghost" size="sm" onClick={() => void downloadTemplate()}>
              <Download className="size-4" />
              {tr("Télécharger le modèle CSV", "Download the CSV template")}
            </Button>
          </div>
        )}

        {from === "survey" && (
          <div className="space-y-1">
            <Label htmlFor={`${ids}-survey`}>{tr("Questionnaire à copier", "Questionnaire to copy")}</Label>
            {surveys === null && !error ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
              </p>
            ) : surveys && surveys.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tr("Aucun autre questionnaire pour l'instant.", "No other questionnaire yet.")}</p>
            ) : (
              surveys && (
                <select
                  id={`${ids}-survey`}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  defaultValue=""
                  disabled={busy}
                  onChange={(event) => {
                    const id = event.target.value;
                    if (!id) return;
                    void run(async () => {
                      const { survey } = await adminApi<{ survey: Survey }>(`surveys/${id}`);
                      return (await loadImport()).questionsFromSurvey(survey.draft);
                    });
                  }}
                >
                  <option value="">{tr("Choisir…", "Choose…")}</option>
                  {surveys.map((survey) => (
                    <option key={survey.id} value={survey.id}>
                      {survey.title}
                    </option>
                  ))}
                </select>
              )
            )}
          </div>
        )}

        {from === "project" && (
          <div className="space-y-1">
            <Label htmlFor={`${ids}-project`}>{tr("Projet dont reprendre les variables", "Project whose variables to reuse")}</Label>
            {withCodebook.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tr("Aucun projet avec des données sur cet appareil.", "No project with data on this device.")}</p>
            ) : (
              <select
                id={`${ids}-project`}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                defaultValue=""
                disabled={busy}
                onChange={(event) => {
                  const project = withCodebook.find((item) => item.id === event.target.value);
                  if (project) void run(async () => (await loadImport()).questionsFromCodebook(project.codebook));
                }}
              >
                <option value="">{tr("Choisir…", "Choose…")}</option>
                {withCodebook.map((project) => (
                  <option key={project.id} value={project.id}>
                    {tr(`${project.name} (${project.codebook.length} variables)`, `${project.name} (${project.codebook.length} variables)`)}
                  </option>
                ))}
              </select>
            )}
            <p className="text-xs text-muted-foreground">
              {tr(
                "Une question par variable du dictionnaire : texte, type, bornes et modalités repris.",
                "One question per codebook variable: label, type, bounds and categories reused.",
              )}
            </p>
          </div>
        )}

        {from === "remote" && (
          <div className="space-y-3">
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="sr-only">{tr("Serveur de collecte", "Collection server")}</legend>
              {(
                [
                  ["kobo", "KoboToolbox"],
                  ["odk", "ODK Central"],
                ] as Array<[ConnectorProvider, string]>
              ).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${ids}-provider`}
                    checked={provider === id}
                    onChange={() => {
                      setProvider(id);
                      setRemote(null);
                      setResult(null);
                      setError(null);
                    }}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <RemoteSource
              provider={provider}
              disabled={busy}
              onChange={(selection) => {
                setRemote(selection);
                setResult(null);
              }}
            />
            <Button type="button" variant="outline" disabled={!remote || busy} onClick={() => remote && void readRemote(remote)}>
              <CloudDownload className="size-4" />
              {tr("Lire les questions du formulaire", "Read the form's questions")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {tr(
                "Seules les questions sont lues, jamais les réponses. ODK Central : le formulaire doit avoir été déposé en XLSForm.",
                "Only the questions are read, never the answers. ODK Central: the form must have been uploaded as an XLSForm.",
              )}
            </p>
          </div>
        )}

        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Lecture…", "Reading…")}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-3 text-sm">
            {error}
          </p>
        )}

        {result && (
          <div className="space-y-3" aria-live="polite">
            <p className="text-sm font-semibold">
              {tr(
                `${result.questions.length} question${result.questions.length > 1 ? "s" : ""} trouvée${result.questions.length > 1 ? "s" : ""} (${sourceLabel(result.source)})`,
                `${result.questions.length} question${result.questions.length > 1 ? "s" : ""} found (${sourceLabel(result.source)})`,
              )}
            </p>
            <ol
              className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border text-sm"
              aria-label={tr("Aperçu des questions", "Question preview")}
            >
              {result.questions.map((question) => (
                <li key={question.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{question.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {typeLabel(question.type)} · <code>{question.name}</code>
                  </span>
                </li>
              ))}
            </ol>
            {result.warnings.length > 0 && (
              <details open={result.warnings.length <= 3} className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs">
                <summary className="cursor-pointer font-semibold">
                  {tr(`À vérifier après l'import (${result.warnings.length})`, `To check after import (${result.warnings.length})`)}
                </summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {result.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </details>
            )}
            {current.questions.length > 0 && (
              <fieldset className="space-y-1 text-sm">
                <legend className="mb-1 font-medium">{tr("Où les mettre ?", "Where to put them?")}</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name={`${ids}-mode`} checked={mode === "append"} onChange={() => setMode("append")} />
                  {current.questions.length === 1
                    ? tr("Ajouter après la question actuelle", "Add after the current question")
                    : tr(`Ajouter après les ${current.questions.length} questions actuelles`, `Add after the ${current.questions.length} current questions`)}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name={`${ids}-mode`} checked={mode === "replace"} onChange={() => setMode("replace")} />
                  {tr("Remplacer les questions actuelles du brouillon", "Replace the draft's current questions")}
                </label>
                {mode === "replace" && (
                  <p className="text-xs text-muted-foreground">
                    {tr("Les versions déjà publiées et les fiches reçues ne changent pas.", "Published versions and received records don't change.")}
                  </p>
                )}
              </fieldset>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {tr("Annuler", "Cancel")}
          </Button>
          <Button type="button" variant="accent" disabled={!result || busy} onClick={() => void confirm()}>
            {result
              ? tr(
                  `Importer ${result.questions.length} question${result.questions.length > 1 ? "s" : ""}`,
                  `Import ${result.questions.length} question${result.questions.length > 1 ? "s" : ""}`,
                )
              : tr("Importer", "Import")}
          </Button>
        </div>
      </Card>
    </Modal>
  );
}
