"use client";

import { FormEvent, useRef, useState } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, FileSpreadsheet, Loader2, ShieldCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label, Textarea } from "@/components/ui/input";
import { RemoteSource, type RemoteSelection } from "@/components/onboarding/remote-source";
import { CONNECTOR_ERROR_FR, ConnectorRequestError, importRemoteForm } from "@/lib/connectors/client";
import { canStoreCredentials, saveCredentials } from "@/lib/connectors/credentials";
import { parseFileInWorker } from "@/lib/engine/client";
import { DEFAULT_RESEARCH_TYPE, RESEARCH_TYPES, researchTypeMeta } from "@/lib/engine/research-types";
import { checkImportFile } from "@/lib/engine/parse";
import { HELP } from "@/lib/help/copy";
import { effectiveLimits } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { createSampleProject, SAMPLE_FILENAME } from "@/lib/sample-data";
import { emptyTable } from "@/lib/engine/table";
import { useAppStore, type DatasetInput } from "@/lib/store/app-store";
import { formatNumber, tr } from "@/lib/i18n";
import { cn, formatBytes } from "@/lib/utils";
import type { Project, ResearchType } from "@/types";
import { ResearchIllustration } from "@/components/brand/illustrations";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { StorageChoice, type StorageSelection } from "@/components/cloud/storage-choice";
import { sendProjectToCloud } from "@/lib/cloud/projects";

const LOADING_TOAST = "dataset-import";

type SourceKind = "file" | "kobo" | "odk" | "sample";
function sources(): Array<{ id: SourceKind; label: string }> {
  return [
    { id: "file", label: tr("Fichier (CSV, Excel)", "File (CSV, Excel)") },
    { id: "kobo", label: "KoboToolbox" },
    { id: "odk", label: "ODK Central" },
    { id: "sample", label: tr("Jeu d'exemple", "Sample data") },
  ];
}

type Step = "read" | "infer" | "open";
function steps(empty: boolean): Array<{ id: Step; label: string }> {
  return [
    { id: "read", label: empty ? tr("Création du projet", "Creating the project") : tr("Lecture des données", "Reading the data") },
    { id: "infer", label: empty ? tr("Préparation de l'espace de travail", "Preparing the workspace") : tr("Dictionnaire et contrôles", "Dictionary and checks") },
    { id: "open", label: tr("Ouverture du projet", "Opening the project") },
  ];
}

/** Durée minimale de l'écran de préparation ; un import plus long n'attend rien de plus. */
const MIN_LOADING_MS = 3_000;

/**
 * Création d'un projet, ou premier import dans un projet vide (`target`). Sans fichier, le
 * projet est créé vide : le jeu d'exemple n'est chargé que s'il est choisi comme source.
 */
export function ImportForm({ target }: { target?: Project }) {
  const router = useRouter();
  const createProject = useAppStore((state) => state.createProject);
  const fillProject = useAppStore((state) => state.fillProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [confirmDialog, confirm] = useConfirm();
  const [name, setName] = useState(() => tr("Mon projet de recherche", "My research project"));
  const [researchType, setResearchType] = useState<ResearchType>(DEFAULT_RESEARCH_TYPE);
  const [discipline, setDiscipline] = useState(researchTypeMeta(DEFAULT_RESEARCH_TYPE).discipline);
  const research = researchTypeMeta(researchType);

  function pickResearchType(next: ResearchType) {
    // La discipline suit le type tant que l'utilisateur ne l'a pas personnalisée.
    if (!discipline || discipline === research.discipline) setDiscipline(researchTypeMeta(next).discipline);
    setResearchType(next);
  }
  const [description, setDescription] = useState("");
  const [step, setStep] = useState<Step | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sourceKind, setSourceKind] = useState<SourceKind>("file");
  const [remote, setRemote] = useState<RemoteSelection | null>(null);
  const [rememberAccess, setRememberAccess] = useState(true);
  const [fileError, setFileError] = useState<string | null>(null);
  const [storage, setStorage] = useState<StorageSelection>({ mode: "local" });
  const busy = step !== null;
  const fromFile = sourceKind === "file";
  const createsEmpty = !target && fromFile && !file;

  const startedAt = useRef(0);
  // Projet ouvert : l'écran de préparation reste jusqu'à la page suivante.
  const opened = useRef(false);

  function start() {
    startedAt.current = performance.now();
    opened.current = false;
    setStep("read");
  }

  function end() {
    if (!opened.current) setStep(null);
  }

  async function waitUntil(ms: number) {
    const rest = startedAt.current + ms - performance.now();
    if (rest > 0) await new Promise((resolve) => setTimeout(resolve, rest));
  }

  /** Données lues : déroule les étapes restantes, à appeler juste avant de créer le projet. */
  async function prepare() {
    await waitUntil(MIN_LOADING_MS / 3);
    setStep("infer");
    await waitUntil((MIN_LOADING_MS * 2) / 3);
    setStep("open");
    await waitUntil(MIN_LOADING_MS);
  }

  /** Même import, dans un nouveau projet ou dans le projet vide déjà ouvert. */
  function addProject(input: DatasetInput) {
    return target ? fillProject(target.id, input) : createProject({ name, discipline, researchType, description, ...input });
  }

  /** Projet « cloud » : envoi de la version brute ; en cas d'échec, il reste local. */
  async function openProject(projectId: string) {
    const org = target ? target.cloudTarget : storage.mode === "cloud" ? storage.org : undefined;
    if (org) {
      toast.loading(tr("Envoi dans le cloud…", "Uploading to the cloud…"), { id: LOADING_TOAST });
      try {
        await sendProjectToCloud(projectId, org);
        toast.success(tr("Projet enregistré dans le cloud.", "Project saved to the cloud."), { id: LOADING_TOAST });
      } catch {
        toast.error(
          tr("Envoi dans le cloud impossible : le projet reste sur cet appareil. Réessayez depuis la liste des projets.", "Cloud upload failed: the project stays on this device. Retry from the project list."),
          { id: LOADING_TOAST },
        );
      }
    }
    opened.current = true;
    if (!target) router.push(`/app/projects/${projectId}`);
  }

  function pickFile(next: File | null) {
    setFile(next);
    if (!next) {
      setFileError(null);
      return;
    }
    const check = checkImportFile(next);
    setFileError(check.ok ? null : check.error);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sourceKind === "kobo" || sourceKind === "odk") {
      await importRemote(sourceKind);
      return;
    }
    if (createsEmpty) {
      await createEmpty();
      return;
    }
    if (fromFile && file) {
      const check = checkImportFile(file);
      if (!check.ok) {
        setFileError(check.error);
        toast.error(check.error);
        return;
      }
    }
    start();
    toast.loading(fromFile && file
        ? tr(`Lecture de « ${file.name} »…`, `Reading “${file.name}”…`)
        : tr("Chargement du jeu d’exemple…", "Loading the sample data…"), {
      id: LOADING_TOAST,
    });
    try {
      if (!fromFile || !file) {
        const sample = createSampleProject();
        // Le projet démo contient des mesures d'enfants : sans type choisi, il prend
        // le type « malnutrition infantile » pour que ses contrôles et calculs aient un sens.
        const demoType = researchType === DEFAULT_RESEARCH_TYPE ? "nutrition" : researchType;
        await prepare();
        const result = createProject({
          name,
          discipline: demoType !== researchType && !discipline ? researchTypeMeta(demoType).discipline : discipline,
          researchType: demoType,
          description: description || sample.description,
          // Dictionnaire, règles et moteurs nutrition : inférés comme pour un vrai fichier.
          table: sample.raw,
          source: "sample",
          filename: SAMPLE_FILENAME,
        });
        if (!result.ok) {
          toast.error(result.error, { id: LOADING_TOAST });
          return;
        }
        toast.success(tr("Données chargées. Ouverture du workbench…", "Data loaded. Opening the workbench…"), { id: LOADING_TOAST });
        await openProject(result.project.id);
        return;
      }

      // Lecture plafonnée à la limite du plan : un fichier de 2 M de lignes n'est
      // jamais chargé en entier pour un plan à 25 000 lignes.
      const maxRows = effectiveLimits(plan).rows;
      const parsed = await parseFileInWorker(file, maxRows);
      if (!parsed.table.rowCount) {
        toast.error(tr("Aucune ligne de données lisible dans ce fichier.", "No readable data rows in this file."), { id: LOADING_TOAST });
        return;
      }
      await prepare();
      const source = /\.xlsx?$/i.test(file.name) ? "xlsx" : "csv";
      const input = {
        table: parsed.table,
        totalRows: parsed.totalRows,
        codebook: parsed.codebook,
        source,
        filename: file.name,
      } as const;
      let result = addProject(input);
      if (!result.ok && result.canTruncate && result.maxRows) {
        toast.dismiss(LOADING_TOAST);
        const firstRows = formatNumber(result.maxRows);
        const accepted = await confirm({
          title: tr("Fichier au-delà de la limite", "File over the limit"),
          body: (
            <>
              <span className="block">{result.error}</span>
              <span className="mt-2 block">
                {tr(
                  `Vous pouvez importer les ${firstRows} premières lignes ; les suivantes ne seront pas lues.`,
                  `You can import the first ${firstRows} rows; the following ones will not be read.`,
                )}
              </span>
            </>
          ),
          confirmLabel: tr(`Importer les ${firstRows} premières lignes`, `Import the first ${firstRows} rows`),
        });
        if (!accepted) {
          toast.message(tr("Import annulé.", "Import cancelled."));
          return;
        }
        result = addProject({ ...input, truncateToLimit: true });
      }
      if (!result.ok) {
        toast.error(result.error, { id: LOADING_TOAST });
        return;
      }
      const count = formatNumber(result.project.dataset.rowCount);
      toast.success(
        result.truncated
          ? tr(`${count} lignes importées (fichier tronqué à la limite autorisée).`, `${count} rows imported (file cut at the allowed limit).`)
          : tr(
              `${count} lignes lues en ${(parsed.ms / 1000).toFixed(1)} s. Dictionnaire inféré.`,
              `${count} rows read in ${(parsed.ms / 1000).toFixed(1)} s. Dictionary inferred.`,
            ),
        { id: LOADING_TOAST },
      );
      await openProject(result.project.id);
    } catch (error) {
      const quota =
        (error instanceof DOMException && error.name === "QuotaExceededError") ||
        (error instanceof Error && /quota/i.test(error.message));
      toast.error(
        quota
          ? tr(
              "Stockage du navigateur plein. Libérez de l'espace ou supprimez un ancien projet.",
              "Browser storage is full. Free some space or delete an old project.",
            )
          : error instanceof Error && error.message
            ? tr(`Échec du chargement : ${error.message}`, `Loading failed: ${error.message}`)
            : tr("Échec du chargement des données.", "Failed to load the data."),
        { id: LOADING_TOAST },
      );
    } finally {
      end();
    }
  }

  /** Aucune source : projet vide. En cloud, l'envoi attend le premier import. */
  async function createEmpty() {
    start();
    await prepare();
    const org = storage.mode === "cloud" ? storage.org : undefined;
    const result = createProject({
      name,
      discipline,
      researchType,
      description,
      table: emptyTable(),
      source: "empty",
      ...(org ? { cloudTarget: { id: org.id, name: org.name } } : {}),
    });
    if (!result.ok) {
      toast.error(result.error);
      end();
      return;
    }
    opened.current = true;
    toast.success(tr("Projet créé, sans données.", "Project created, with no data."));
    router.push(`/app/projects/${result.project.id}`);
  }

  /** Import des soumissions KoboToolbox / ODK Central via le relais. */
  async function importRemote(provider: "kobo" | "odk") {
    if (!remote) {
      toast.error(tr("Connectez-vous puis choisissez un formulaire.", "Connect, then choose a form."));
      return;
    }
    start();
    toast.loading(tr(`Téléchargement des réponses de « ${remote.form.name} »…`, `Downloading responses from “${remote.form.name}”…`), { id: LOADING_TOAST });
    try {
      const maxRows = effectiveLimits(plan).rows;
      const data = await importRemoteForm(provider, remote.access, remote.form.id, maxRows);
      if (!data.table.rowCount) {
        toast.error(tr("Ce formulaire n'a encore aucune réponse.", "This form has no responses yet."), { id: LOADING_TOAST });
        return;
      }
      await prepare();
      const result = addProject({
        table: data.table,
        source: provider,
        filename: remote.form.name,
        truncateToLimit: true,
        remote: {
          provider,
          server: remote.access.server,
          formId: remote.form.id,
          formName: remote.form.name,
          auto: false,
          intervalMin: 15,
        },
      });
      if (!result.ok) {
        toast.error(result.error, { id: LOADING_TOAST });
        return;
      }
      if (rememberAccess && canStoreCredentials()) {
        // Jeton chiffré sur cet ordinateur pour les synchronisations ; jamais dans le projet.
        await saveCredentials(result.project.id, remote.access).catch(() => undefined);
      }
      const count = formatNumber(data.table.rowCount);
      toast.success(
        data.truncated
          ? tr(
              `${count} réponses importées sur ${formatNumber(data.totalRows)} (limite atteinte).`,
              `${count} of ${formatNumber(data.totalRows)} responses imported (limit reached).`,
            )
          : tr(`${count} réponses importées. Dictionnaire préparé.`, `${count} responses imported. Dictionary ready.`),
        { id: LOADING_TOAST },
      );
      await openProject(result.project.id);
    } catch (error) {
      const code = error instanceof ConnectorRequestError ? error.message : "upstream";
      toast.error(CONNECTOR_ERROR_FR[code] ?? CONNECTOR_ERROR_FR.upstream, { id: LOADING_TOAST });
    } finally {
      end();
    }
  }

  const STEPS = steps(createsEmpty);
  const stepIndex = step ? STEPS.findIndex((item) => item.id === step) : -1;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {target ? (
        <div>
          <h2 className="text-lg font-semibold">{tr("Ce projet n'a pas encore de données", "This project has no data yet")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "Importez un fichier CSV ou Excel, ou connectez KoboToolbox ou ODK Central : le dictionnaire et les contrôles seront préparés à ce moment-là.",
              "Import a CSV or Excel file, or connect KoboToolbox or ODK Central: the dictionary and the checks are prepared at that point.",
            )}
            {target.cloudTarget
              ? ` ${tr(`Le projet partira dans « ${target.cloudTarget.name} » dès le premier import.`, `The project goes to “${target.cloudTarget.name}” on the first import.`)}`
              : null}
          </p>
        </div>
      ) : (
        <div>
          <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-400">
            {tr("Nouveau projet", "New project")}
          </p>
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold">
            {tr("Importer un jeu de données", "Import a dataset")}
            <FieldHelp text={HELP.panels.importTitle} label={tr("Aide : créer un projet", "Help: create a project")} />
          </h1>
          <DismissibleHint id="import-intro" variant="inline" className="mt-2">
            {tr(
              "Déposez un fichier CSV ou Excel (export de questionnaire, registre, résultats de laboratoire…), ou connectez KoboToolbox ou ODK Central. Pas encore de données ? Créez le projet vide et importez-les plus tard. Moko reconnaît les colonnes et prépare les contrôles adaptés à votre type de recherche.",
              "Drop a CSV or Excel file (questionnaire export, register, laboratory results…), or connect KoboToolbox or ODK Central. No data yet? Create the project empty and import later. Moko recognises the columns and prepares the checks that fit your type of research.",
            )}
          </DismissibleHint>
        </div>
      )}

      <p className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs text-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span>
          {fromFile || sourceKind === "sample" ? (
            <>
              <strong className="font-semibold">{tr("Traitement 100 % local.", "100% local processing.")}</strong>{" "}
              {tr(
                "Le fichier est lu et nettoyé dans votre navigateur ; aucune donnée n'est envoyée à un serveur.",
                "The file is read and cleaned in your browser; no data is sent to a server.",
              )}
            </>
          ) : (
            <>
              <strong className="font-semibold">{tr("Nettoyage local.", "Local cleaning.")}</strong>{" "}
              {tr(
                `Les réponses passent par le serveur Moko, sans y être enregistrées, car ${sourceKind === "kobo" ? "KoboToolbox" : "ODK Central"} refuse les appels directs du navigateur. Le nettoyage se fait ensuite dans votre navigateur.`,
                `Responses pass through the Moko server without being stored, because ${sourceKind === "kobo" ? "KoboToolbox" : "ODK Central"} refuses direct calls from the browser. Cleaning then happens in your browser.`,
              )}
            </>
          )}
        </span>
      </p>

      <Card className="relative overflow-hidden p-6">
        {busy && (
          <div
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background p-6"
            role="status"
            aria-live="polite"
          >
            <ResearchIllustration className="h-44 w-auto max-w-full" />
            <ol className="w-full max-w-xs space-y-2.5">
              {STEPS.map((item, index) => {
                const done = index < stepIndex;
                const current = index === stepIndex;
                return (
                  <li key={item.id} className="flex items-center gap-2.5 text-sm">
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                        done && "border-emerald-500 bg-emerald-500 text-white",
                        current && "border-cyan-500 text-cyan-600 dark:text-cyan-400",
                        !done && !current && "border-border text-muted-foreground",
                      )}
                    >
                      {done ? <Check className="size-3.5" /> : current ? <Loader2 className="size-3.5 animate-spin" /> : index + 1}
                    </span>
                    <span className={cn(current ? "font-semibold text-foreground" : "text-muted-foreground")}>
                      {item.label}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        <form className="space-y-4" onSubmit={onSubmit}>
          {target ? null : (
          <>
          <div>
            <LabelWithHelp htmlFor="name" help={HELP.onboarding.name}>
              {tr("Nom du projet", "Project name")}
            </LabelWithHelp>
            <Input id="name" required value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
          </div>
          <div>
            <LabelWithHelp htmlFor="research-type" help={HELP.onboarding.researchType}>
              {tr("Type de recherche", "Type of research")}
            </LabelWithHelp>
            <select
              id="research-type"
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              value={researchType}
              onChange={(e) => pickResearchType(e.target.value as ResearchType)}
              disabled={busy}
              aria-describedby="research-type-hint"
            >
              {RESEARCH_TYPES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <p id="research-type-hint" className="mt-1.5 text-xs text-muted-foreground">
              {research.hint}{" "}
              {tr("Les autres moteurs restent disponibles dans l'onglet Règles.", "The other engines stay available in the Rules tab.")}
            </p>
          </div>
          <div>
            <LabelWithHelp htmlFor="discipline" help={HELP.onboarding.discipline}>
              {tr("Discipline", "Field")}
            </LabelWithHelp>
            <Input
              id="discipline"
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              placeholder={tr("Santé publique, épidémiologie, agronomie...", "Public health, epidemiology, agronomy...")}
              disabled={busy}
            />
          </div>
          <div>
            <LabelWithHelp htmlFor="description" help={HELP.onboarding.description}>
              {tr("Objectif de l'étude", "Study objective")}
            </LabelWithHelp>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr("Couverture vaccinale des ménages, district de Kasongo, mars 2026...", "Household vaccination coverage, Kasongo district, March 2026...")}
              disabled={busy}
            />
          </div>
          </>
          )}
          <fieldset>
            <legend className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              {tr("Source des données", "Data source")}
              <FieldHelp text={HELP.connectors.source} label={tr("Aide source des données", "Data source help")} />
            </legend>
            <div className={cn("grid gap-2", target ? "sm:grid-cols-3" : "sm:grid-cols-2")} role="radiogroup">
              {sources().filter((item) => !target || item.id !== "sample").map((item) => (
                <label
                  key={item.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm",
                    sourceKind === item.id
                      ? "border-cyan-500 bg-cyan-500/10 font-semibold"
                      : "border-border hover:bg-muted/50",
                  )}
                >
                  <input
                    type="radio"
                    name="source-kind"
                    value={item.id}
                    checked={sourceKind === item.id}
                    disabled={busy}
                    onChange={() => {
                      setSourceKind(item.id);
                      setRemote(null);
                    }}
                  />
                  {item.label}
                </label>
              ))}
            </div>
          </fieldset>
          {sourceKind === "sample" ? (
            <p className="rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/5 p-5 text-sm text-muted-foreground">
              {tr(
                "Données inventées pour essayer : un dépistage de malnutrition (16 enfants), ouvert avec le type « Malnutrition infantile » si vous n'en choisissez pas d'autre.",
                "Made-up data to try things out: a malnutrition screening (16 children), opened with the “Child malnutrition” type unless you pick another.",
              )}
            </p>
          ) : sourceKind === "file" ? (
          <div
            className={cn(
              "rounded-xl border border-dashed p-5",
              fileError ? "border-rose-500/50 bg-rose-500/5" : "border-cyan-500/40 bg-cyan-500/5",
            )}
          >
            <div className="flex items-center gap-1.5">
              <Upload className="size-4 text-cyan-600 dark:text-cyan-400" aria-hidden />
              <Label htmlFor="file" className="mb-0 text-sm font-semibold text-foreground">
                {tr("Fichier de données (CSV, TSV ou Excel)", "Data file (CSV, TSV or Excel)")}
              </Label>
              <FieldHelp text={HELP.onboarding.file} label={tr("Aide fichier", "File help")} />
            </div>
            <Input
              id="file"
              name="file"
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xls"
              className="mt-3"
              disabled={busy}
              aria-invalid={fileError ? true : undefined}
              aria-describedby="file-hint"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
            <div id="file-hint" className="mt-2 text-xs">
              {fileError ? (
                <p className="font-medium text-rose-600 dark:text-rose-400">{fileError}</p>
              ) : file ? (
                <p className="flex items-center gap-1.5 text-foreground">
                  <FileSpreadsheet className="size-3.5 text-cyan-600 dark:text-cyan-400" aria-hidden />
                  <span className="truncate font-mono">{file.name}</span>
                  <span className="text-muted-foreground">· {formatBytes(file.size)}</span>
                </p>
              ) : (
                <p className="text-muted-foreground">
                  {target
                    ? null
                    : `${tr("Facultatif : sans fichier, le projet est créé vide et vous importez les données plus tard.", "Optional: without a file, the project is created empty and you import the data later.")} `}
                  {isSaasEnabled() ? tr("Limite du plan", "Plan limit") : tr("Limite", "Limit")}
                  {tr(` : ${formatNumber(effectiveLimits(plan).rows)} lignes.`, `: ${formatNumber(effectiveLimits(plan).rows)} rows.`)}
                </p>
              )}
            </div>
            <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground" data-testid="practice-files">
              <span className="font-semibold text-foreground">{tr("Pour s’entraîner :", "To practise:")}</span>{" "}
              {tr(
                "un cas d’exemple de 2 000 enfants (données inventées) avec des erreurs à trouver. Téléchargez",
                "a sample case of 2,000 children (made-up data) with errors to find. Download",
              )}{" "}
              <a className="font-semibold text-cyan-700 underline underline-offset-2 dark:text-cyan-400" href="/samples/cas-test-2000/depistage_2000_brut.csv" download>
                {tr("le fichier brut", "the raw file")}
              </a>
              {", "}
              <a className="font-semibold text-cyan-700 underline underline-offset-2 dark:text-cyan-400" href="/samples/cas-test-2000/zones_sante.csv" download>
                {tr("les zones de santé", "the health zones")}
              </a>
              {tr(" et ", " and ")}
              <a className="font-semibold text-cyan-700 underline underline-offset-2 dark:text-cyan-400" href="/samples/cas-test-2000/corrections.csv" download>
                {tr("les corrections", "the corrections")}
              </a>
              {tr(", puis suivez ", ", then follow ")}
              <a
                className="font-semibold text-cyan-700 underline underline-offset-2 dark:text-cyan-400"
                href="/samples/cas-test-2000/guide.html"
                target="_blank"
                rel="noopener"
              >
                {tr("le guide pas à pas", "the step-by-step guide (in French)")}
              </a>
              .
            </p>
          </div>
          ) : (
            <div className="space-y-3">
              <RemoteSource provider={sourceKind} disabled={busy} onChange={setRemote} />
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-cyan-600"
                  checked={rememberAccess}
                  disabled={busy}
                  onChange={(event) => setRememberAccess(event.target.checked)}
                />
                <span>
                  {tr(
                    "Garder l'accès sur cet ordinateur, chiffré, pour synchroniser les nouvelles réponses",
                    "Keep the access on this computer, encrypted, to sync new responses",
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {tr(
                      "Le jeton n'est jamais enregistré dans le projet ni envoyé ailleurs qu'au serveur Kobo / ODK.",
                      "The token is never saved in the project nor sent anywhere but the Kobo / ODK server.",
                    )}
                  </span>
                </span>
              </label>
            </div>
          )}
          {target ? null : <StorageChoice onChange={setStorage} />}
          <Button
            tip={
              target
                ? tr("Lire les données et lancer le nettoyage automatique", "Read the data and run the automatic cleaning")
                : createsEmpty
                  ? tr("Créer le projet sans données ; l'import se fera depuis le projet", "Create the project with no data; import later from the project")
                  : tr("Créer le projet, lancer le nettoyage automatique et ouvrir l'atelier", "Create the project, run the automatic cleaning and open the workbench")
            }
            type="submit"
            variant="accent"
            disabled={busy || (fromFile ? Boolean(fileError) || (Boolean(target) && !file) : sourceKind !== "sample" && !remote)}
            className="w-full"
          >
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {tr("Import en cours…", "Importing…")}
              </>
            ) : (
              target
                ? tr("Importer les données", "Import the data")
                : createsEmpty
                  ? tr("Créer un projet vide", "Create an empty project")
                  : tr("Créer et ouvrir le workbench", "Create and open the workbench")
            )}
          </Button>
        </form>
      </Card>
      {confirmDialog}
    </div>
  );
}
