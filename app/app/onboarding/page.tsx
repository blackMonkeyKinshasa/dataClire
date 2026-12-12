"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, FileSpreadsheet, Loader2, ShieldCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label, Textarea } from "@/components/ui/input";
import { RemoteSource, type RemoteSelection } from "@/components/onboarding/remote-source";
import { CONNECTOR_ERROR_FR, ConnectorRequestError, importRemoteForm } from "@/lib/connectors/client";
import { parseFileInWorker } from "@/lib/engine/client";
import { DEFAULT_RESEARCH_TYPE, RESEARCH_TYPES, researchTypeMeta } from "@/lib/engine/research-types";
import { checkImportFile } from "@/lib/engine/parse";
import { HELP } from "@/lib/help/copy";
import { effectiveLimits } from "@/lib/plans";
import { isSaasEnabled } from "@/lib/saas/mode";
import { createSampleProject, SAMPLE_FILENAME } from "@/lib/sample-data";
import { useAppStore } from "@/lib/store/app-store";
import { cn, formatBytes } from "@/lib/utils";
import type { ResearchType } from "@/types";

const LOADING_TOAST = "dataset-import";

type SourceKind = "file" | "kobo" | "odk";
const SOURCES: Array<{ id: SourceKind; label: string }> = [
  { id: "file", label: "Fichier (CSV, Excel)" },
  { id: "kobo", label: "KoboToolbox" },
  { id: "odk", label: "ODK Central" },
];

type Step = "read" | "infer" | "open";
const STEPS: Array<{ id: Step; label: string }> = [
  { id: "read", label: "Lecture du fichier" },
  { id: "infer", label: "Dictionnaire et contrôles" },
  { id: "open", label: "Ouverture du workbench" },
];

export default function OnboardingPage() {
  const router = useRouter();
  const createProject = useAppStore((state) => state.createProject);
  const plan = useAppStore((state) => state.subscription.plan);
  const [name, setName] = useState("Dépistage nutritionnel");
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
  const [fileError, setFileError] = useState<string | null>(null);
  const busy = step !== null;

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
    if (sourceKind !== "file") {
      await importRemote();
      return;
    }
    if (file) {
      const check = checkImportFile(file);
      if (!check.ok) {
        setFileError(check.error);
        toast.error(check.error);
        return;
      }
    }
    setStep("read");
    toast.loading(file ? `Lecture de « ${file.name} »…` : "Chargement du jeu d’exemple…", {
      id: LOADING_TOAST,
    });
    try {
      if (!file) {
        const sample = createSampleProject();
        const result = createProject({
          name,
          discipline,
          researchType,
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
        setStep("open");
        toast.success("Données chargées. Ouverture du workbench…", { id: LOADING_TOAST });
        router.push(`/app/projects/${result.project.id}`);
        return;
      }

      // Lecture plafonnée à la limite du plan : un fichier de 2 M de lignes n'est
      // jamais chargé en entier pour un plan à 25 000 lignes.
      const maxRows = effectiveLimits(plan).rows;
      const parsed = await parseFileInWorker(file, maxRows);
      if (!parsed.table.rowCount) {
        toast.error("Aucune ligne de données lisible dans ce fichier.", { id: LOADING_TOAST });
        return;
      }
      setStep("infer");
      const source = /\.xlsx?$/i.test(file.name) ? "xlsx" : "csv";
      const input = {
        name,
        discipline,
        researchType,
        description,
        table: parsed.table,
        totalRows: parsed.totalRows,
        codebook: parsed.codebook,
        source,
        filename: file.name,
      } as const;
      let result = createProject(input);
      if (!result.ok && result.canTruncate && result.maxRows) {
        toast.dismiss(LOADING_TOAST);
        const accepted = window.confirm(
          `${result.error}\n\nImporter les ${result.maxRows.toLocaleString("fr-FR")} premières lignes pour continuer ?`,
        );
        if (!accepted) {
          toast.message("Import annulé.");
          return;
        }
        result = createProject({ ...input, truncateToLimit: true });
      }
      if (!result.ok) {
        toast.error(result.error, { id: LOADING_TOAST });
        return;
      }
      setStep("open");
      const count = result.project.dataset.rowCount.toLocaleString("fr-FR");
      toast.success(
        result.truncated
          ? `${count} lignes importées (fichier tronqué à la limite autorisée).`
          : `${count} lignes lues en ${(parsed.ms / 1000).toFixed(1)} s. Dictionnaire inféré.`,
        { id: LOADING_TOAST },
      );
      router.push(`/app/projects/${result.project.id}`);
    } catch (error) {
      const quota =
        (error instanceof DOMException && error.name === "QuotaExceededError") ||
        (error instanceof Error && /quota/i.test(error.message));
      toast.error(
        quota
          ? "Stockage du navigateur plein. Libérez de l'espace ou supprimez un ancien projet."
          : error instanceof Error && error.message
            ? `Échec du chargement : ${error.message}`
            : "Échec du chargement des données.",
        { id: LOADING_TOAST },
      );
    } finally {
      setStep(null);
    }
  }

  /** Import des soumissions KoboToolbox / ODK Central via le relais. */
  async function importRemote() {
    if (sourceKind === "file") return;
    if (!remote) {
      toast.error("Connectez-vous puis choisissez un formulaire.");
      return;
    }
    const provider = sourceKind;
    setStep("read");
    toast.loading(`Téléchargement des réponses de « ${remote.form.name} »…`, { id: LOADING_TOAST });
    try {
      const maxRows = effectiveLimits(plan).rows;
      const data = await importRemoteForm(provider, remote.access, remote.form.id, maxRows);
      if (!data.table.rowCount) {
        toast.error("Ce formulaire n'a encore aucune réponse.", { id: LOADING_TOAST });
        return;
      }
      setStep("infer");
      const result = createProject({
        name,
        discipline,
        researchType,
        description,
        table: data.table,
        source: provider,
        filename: remote.form.name,
        truncateToLimit: true,
      });
      if (!result.ok) {
        toast.error(result.error, { id: LOADING_TOAST });
        return;
      }
      setStep("open");
      const count = data.table.rowCount.toLocaleString("fr-FR");
      toast.success(
        data.truncated
          ? `${count} réponses importées sur ${data.totalRows.toLocaleString("fr-FR")} (limite atteinte).`
          : `${count} réponses importées. Dictionnaire préparé.`,
        { id: LOADING_TOAST },
      );
      router.push(`/app/projects/${result.project.id}`);
    } catch (error) {
      const code = error instanceof ConnectorRequestError ? error.message : "upstream";
      toast.error(CONNECTOR_ERROR_FR[code] ?? CONNECTOR_ERROR_FR.upstream, { id: LOADING_TOAST });
    } finally {
      setStep(null);
    }
  }

  const stepIndex = step ? STEPS.findIndex((item) => item.id === step) : -1;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-600 dark:text-cyan-400">
          Nouveau projet
        </p>
        <h1 className="mt-2 text-2xl font-black">Importer un jeu de données</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Déposez un fichier CSV ou Excel (KoboToolbox, ODK, SMART, registre CMAM), ou démarrez avec
          le jeu d&apos;exemple. DataClira reconnaît les colonnes et prépare les contrôles adaptés à
          votre type de recherche.
        </p>
      </div>

      <p className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs text-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span>
          {sourceKind === "file" ? (
            <>
              <strong className="font-semibold">Traitement 100 % local.</strong> Le fichier est lu et
              nettoyé dans votre navigateur ; aucune donnée n&apos;est envoyée à un serveur.
            </>
          ) : (
            <>
              <strong className="font-semibold">Nettoyage local.</strong> Les réponses passent par le
              serveur DataClira, sans y être enregistrées, car {sourceKind === "kobo" ? "KoboToolbox" : "ODK Central"}{" "}
              refuse les appels directs du navigateur. Le nettoyage se fait ensuite dans votre navigateur.
            </>
          )}
        </span>
      </p>

      <Card className="relative overflow-hidden p-6">
        {busy && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-background/90 p-6"
            role="status"
            aria-live="polite"
          >
            <ol className="w-full max-w-xs space-y-2.5">
              {STEPS.map((item, index) => {
                const done = index < stepIndex;
                const current = index === stepIndex;
                return (
                  <li key={item.id} className="flex items-center gap-2.5 text-sm">
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold",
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
            <p className="max-w-xs text-center text-xs text-muted-foreground">
              Calcul en arrière-plan : la page reste réactive.
            </p>
          </div>
        )}
        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <LabelWithHelp htmlFor="name" help={HELP.onboarding.name}>
              Nom du projet
            </LabelWithHelp>
            <Input id="name" required value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
          </div>
          <div>
            <LabelWithHelp htmlFor="research-type" help={HELP.onboarding.researchType}>
              Type de recherche
            </LabelWithHelp>
            <select
              id="research-type"
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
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
              {research.hint} Les autres moteurs restent disponibles dans l&apos;onglet Règles.
            </p>
          </div>
          <div>
            <LabelWithHelp htmlFor="discipline" help={HELP.onboarding.discipline}>
              Discipline
            </LabelWithHelp>
            <Input
              id="discipline"
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              placeholder="Nutrition infantile, santé publique..."
              disabled={busy}
            />
          </div>
          <div>
            <LabelWithHelp htmlFor="description" help={HELP.onboarding.description}>
              Objectif de l&apos;étude
            </LabelWithHelp>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Dépistage MUAC et z-scores OMS, enfants de 6 à 59 mois..."
              disabled={busy}
            />
          </div>
          <fieldset>
            <legend className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              Source des données
              <FieldHelp text={HELP.connectors.source} label="Aide source des données" />
            </legend>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
              {SOURCES.map((item) => (
                <label
                  key={item.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm",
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
          {sourceKind === "file" ? (
          <div
            className={cn(
              "rounded-2xl border border-dashed p-5",
              fileError ? "border-rose-500/50 bg-rose-500/5" : "border-cyan-500/40 bg-cyan-500/5",
            )}
          >
            <div className="flex items-center gap-1.5">
              <Upload className="size-4 text-cyan-600 dark:text-cyan-400" aria-hidden />
              <Label htmlFor="file" className="mb-0 text-sm font-semibold text-foreground">
                Fichier de données (CSV, TSV ou Excel)
              </Label>
              <FieldHelp text={HELP.onboarding.file} label="Aide fichier" />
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
                  Sans fichier, le projet démo (dépistage nutritionnel, enfants de 6 à 59 mois) est
                  utilisé. {isSaasEnabled() ? "Limite du plan" : "Limite"} :{" "}
                  {effectiveLimits(plan).rows.toLocaleString("fr-FR")} lignes.
                </p>
              )}
            </div>
          </div>
          ) : (
            <RemoteSource provider={sourceKind} disabled={busy} onChange={setRemote} />
          )}
          <Button
            type="submit"
            variant="accent"
            disabled={busy || (sourceKind === "file" ? Boolean(fileError) : !remote)}
            className="w-full"
          >
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Import en cours…
              </>
            ) : (
              "Créer et ouvrir le workbench"
            )}
          </Button>
        </form>
      </Card>
    </div>
  );
}
