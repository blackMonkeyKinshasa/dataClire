"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldHelp, LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label, Textarea } from "@/components/ui/input";
import { parseSpreadsheet } from "@/lib/engine/parse";
import { HELP } from "@/lib/help/copy";
import { createSampleProject } from "@/lib/sample-data";
import { useAppStore } from "@/lib/store/app-store";

export default function OnboardingPage() {
  const router = useRouter();
  const createProject = useAppStore((state) => state.createProject);
  const [name, setName] = useState("Nouvelle enquête");
  const [discipline, setDiscipline] = useState("Sciences sociales");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = (form.elements.namedItem("file") as HTMLInputElement).files?.[0];
    setBusy(true);
    try {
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
          toast.error(result.error);
          return;
        }
        router.push(`/app/projects/${result.project.id}`);
        return;
      }
      const parsed = await parseSpreadsheet(file);
      if (!parsed.rows.length) {
        toast.error("Impossible de lire ce fichier.");
        return;
      }
      const result = createProject({
        name,
        discipline,
        description,
        rows: parsed.rows,
        source: file.name.endsWith(".xlsx") ? "xlsx" : "csv",
        filename: file.name,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Projet créé. Le codebook a été inféré automatiquement.");
      router.push(`/app/projects/${result.project.id}`);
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
      <Card className="p-6">
        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <LabelWithHelp htmlFor="name" help={HELP.onboarding.name}>
              Nom du projet
            </LabelWithHelp>
            <Input id="name" required value={name} onChange={(e) => setName(e.target.value)} />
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
            />
          </div>
          <div className="rounded-2xl border border-dashed border-cyan-500/40 bg-cyan-500/5 p-6 text-center">
            <Upload className="mx-auto size-6 text-cyan-500" />
            <div className="mt-3 flex items-center justify-center gap-1.5">
              <Label htmlFor="file" className="mb-0 cursor-pointer text-sm font-semibold text-foreground">
                Déposer un CSV ou un classeur Excel
              </Label>
              <FieldHelp text={HELP.onboarding.file} label="Aide fichier" />
            </div>
            <Input id="file" name="file" type="file" accept=".csv,.tsv,.xlsx,.xls" className="mt-3" />
            <p className="mt-2 text-xs text-muted-foreground">
              Sans fichier, le projet démo KoboToolbox est utilisé.
            </p>
          </div>
          <Button type="submit" variant="accent" disabled={busy} className="w-full">
            {busy ? "Préparation du codebook..." : "Créer et ouvrir le workbench"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
