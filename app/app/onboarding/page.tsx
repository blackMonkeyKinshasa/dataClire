"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label, Textarea } from "@/components/ui/input";
import { parseSpreadsheet } from "@/lib/engine/parse";
import { HELP } from "@/lib/help/copy";
import { createSampleProject } from "@/lib/sample-data";
import { useAppStore } from "@/lib/store/app-store";

const LOADING_TOAST = "dataset-import";

export default function OnboardingPage() {
  const router = useRouter();
  const createProject = useAppStore((state) => state.createProject);
  const [name, setName] = useState("Nouvelle enquête");
  const [discipline, setDiscipline] = useState("Sciences sociales");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = (form.elements.namedItem("file") as HTMLInputElement).files?.[0];
    setBusy(true);
    toast.loading(
      file
        ? `Chargement de « ${file.name} » en cours…`
        : "Chargement du jeu d’exemple en cours…",
      { id: LOADING_TOAST },
    );
    try {
      // Laisse le paint du loader avant le travail synchrone (parse / pipeline).
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!file) {
        const sample = createSampleProject();
        const result = createProject({
          name,
          discipline,
          description: description || sample.description,
          rows: sample.rawRows,
          source: "sample",
          filename: "demo_kobo.csv",
        });
        if (!result.ok) {
          toast.error(result.error, { id: LOADING_TOAST });
          return;
        }
        toast.success("Données chargées. Ouverture du workbench…", { id: LOADING_TOAST });
        router.push(`/app/projects/${result.project.id}`);
        return;
      }
      toast.loading(`Lecture de « ${file.name} »…`, { id: LOADING_TOAST });
      const parsed = await parseSpreadsheet(file);
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!parsed.rows.length) {
        toast.error("Impossible de lire ce fichier.", { id: LOADING_TOAST });
        return;
      }
      toast.loading(
        `Préparation du workbench (${parsed.rows.length.toLocaleString("fr-FR")} lignes)…`,
        { id: LOADING_TOAST },
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      const source = file.name.endsWith(".xlsx") ? "xlsx" : "csv";
      let result = createProject({
        name,
        discipline,
        description,
        rows: parsed.rows,
        source,
        filename: file.name,
      });
      if (!result.ok && result.canTruncate && result.maxRows) {
        const maxRows = result.maxRows;
        toast.dismiss(LOADING_TOAST);
        const accepted = window.confirm(
          `${result.error}\n\nImporter les ${maxRows.toLocaleString("fr-FR")} premières lignes pour continuer ?`,
        );
        if (!accepted) {
          toast.message("Import annulé.");
          return;
        }
        toast.loading(`Import tronqué (${maxRows.toLocaleString("fr-FR")} lignes)…`, {
          id: LOADING_TOAST,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
        result = createProject({
          name,
          discipline,
          description,
          rows: parsed.rows,
          source,
          filename: file.name,
          truncateToLimit: true,
        });
      }
      if (!result.ok) {
        toast.error(result.error, { id: LOADING_TOAST });
        return;
      }
      toast.success(
        result.truncated
          ? `${result.project.rows.length.toLocaleString("fr-FR")} lignes importées (fichier tronqué à la limite du plan).`
          : `${parsed.rows.length.toLocaleString("fr-FR")} lignes chargées. Codebook inféré.`,
        { id: LOADING_TOAST },
      );
      router.push(`/app/projects/${result.project.id}`);
    } catch (error) {
      const quota =
        (error instanceof DOMException && error.name === "QuotaExceededError") ||
        (error instanceof Error && /quota/i.test(error.message));
      toast.error(
        quota
          ? "Jeu trop volumineux pour le stockage du navigateur. Réessayez après rechargement (stockage local étendu)."
          : error instanceof Error && error.message
            ? `Échec du chargement : ${error.message}`
            : "Échec du chargement des données.",
        { id: LOADING_TOAST },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-500">Guidage pas à pas</p>
        <h1 className="mt-2 text-2xl font-black">Importer un jeu de données</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Aucune compétence technique requise : déposez un CSV/Excel, ou démarrez avec le jeu d&apos;exemple
          multi-pays. Le dictionnaire et les sentinelles sont détectés pour vous.
        </p>
      </div>
      <Card className="relative overflow-hidden p-6">
        {busy && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background/80 backdrop-blur-sm"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="size-8 animate-spin text-cyan-500" />
            <p className="text-sm font-semibold text-foreground">Chargement des données…</p>
            <p className="max-w-xs text-center text-xs text-muted-foreground">
              Lecture du fichier, inférence du codebook et préparation du workbench.
            </p>
          </div>
        )}
        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <LabelWithHelp htmlFor="name" help={HELP.onboarding.name}>
              Nom du projet
            </LabelWithHelp>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </div>
          <div>
            <LabelWithHelp htmlFor="discipline" help={HELP.onboarding.discipline}>
              Discipline
            </LabelWithHelp>
            <Input
              id="discipline"
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              placeholder="Économie, agronomie, éducation..."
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
              placeholder="Vague 1 d'une enquête ménages..."
              disabled={busy}
            />
          </div>
          <div className="rounded-2xl border border-dashed border-cyan-500/40 bg-cyan-500/5 p-6 text-center">
            {busy ? (
              <Loader2 className="mx-auto size-6 animate-spin text-cyan-500" />
            ) : (
              <Upload className="mx-auto size-6 text-cyan-500" />
            )}
            <div className="mt-3 flex items-center justify-center gap-1.5">
              <Label htmlFor="file" className="mb-0 cursor-pointer text-sm font-semibold text-foreground">
                Déposer un CSV ou un classeur Excel
              </Label>
              <FieldHelp text={HELP.onboarding.file} label="Aide fichier" />
            </div>
            <Input
              id="file"
              name="file"
              type="file"
              accept=".csv,.tsv,.xlsx,.xls"
              className="mt-3"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                setFileName(file?.name ?? null);
                if (file) {
                  toast.message("Fichier prêt", {
                    description: `« ${file.name} » sera chargé à la création du projet.`,
                  });
                }
              }}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              {fileName
                ? `Sélectionné : ${fileName}`
                : "Sans fichier, le projet démo KoboToolbox est utilisé."}
            </p>
          </div>
          <Button type="submit" variant="accent" disabled={busy} className="w-full">
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Chargement des données…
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
