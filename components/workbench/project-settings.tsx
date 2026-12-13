"use client";

import { useEffect, useId, useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LabelWithHelp } from "@/components/ui/field-help";
import { Input, Textarea } from "@/components/ui/input";
import { HELP } from "@/lib/help/copy";
import { tr } from "@/lib/i18n";
import { DEFAULT_RESEARCH_TYPE, RESEARCH_TYPES, researchTypeMeta } from "@/lib/engine/research-types";
import { editProjectDetails, useAppStore } from "@/lib/store/app-store";
import type { Project, ResearchType } from "@/types";

/** Bouton « Modifier » + fenêtre : nom, type de recherche, discipline, objectif. */
export function EditProjectButton({ project, size = "sm" }: { project: Project; size?: "sm" | "icon" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        tip={tr("Modifier le nom, le type de recherche ou l'objectif du projet", "Edit the project's name, type of research or objective")}
        aria-label={tr(`Modifier le projet ${project.name}`, `Edit project ${project.name}`)}
        onClick={() => setOpen(true)}
      >
        <Pencil className="size-4" />
        {size === "sm" && tr("Modifier", "Edit")}
      </Button>
      {open && <ProjectSettingsDialog project={project} onClose={() => setOpen(false)} />}
    </>
  );
}

function ProjectSettingsDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const updateProject = useAppStore((state) => state.updateProject);
  const currentType = project.researchType ?? DEFAULT_RESEARCH_TYPE;
  const [name, setName] = useState(project.name);
  const [researchType, setResearchType] = useState<ResearchType>(currentType);
  const [discipline, setDiscipline] = useState(project.discipline);
  const [description, setDescription] = useState(project.description);
  const ids = useId();
  const research = researchTypeMeta(researchType);
  const typeChanged = researchType !== currentType;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function pickType(next: ResearchType) {
    // La discipline suit le type tant que l'utilisateur ne l'a pas personnalisée.
    const previousDefault = researchTypeMeta(researchType).discipline;
    if (!discipline.trim() || discipline === previousDefault) setDiscipline(researchTypeMeta(next).discipline);
    setResearchType(next);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      toast.error(tr("Le nom du projet ne peut pas être vide.", "The project name cannot be empty."));
      return;
    }
    const next = editProjectDetails(project, { name, researchType, discipline, description });
    if (next !== project) {
      updateProject(project.id, () => next);
      toast.success(tr("Projet mis à jour.", "Project updated."));
    }
    onClose();
  }

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-slate-950/70 p-4" onClick={onClose}>
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        className="max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <form onSubmit={submit} className="space-y-4">
          <h2 id={`${ids}-title`} className="text-base font-bold">
            {tr("Modifier le projet", "Edit the project")}
          </h2>
          <div>
            <LabelWithHelp htmlFor={`${ids}-name`} help={HELP.onboarding.name}>
              {tr("Nom du projet", "Project name")}
            </LabelWithHelp>
            <Input id={`${ids}-name`} required value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <div>
            <LabelWithHelp htmlFor={`${ids}-type`} help={HELP.onboarding.researchType}>
              {tr("Type de recherche", "Type of research")}
            </LabelWithHelp>
            <select
              id={`${ids}-type`}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              value={researchType}
              onChange={(e) => pickType(e.target.value as ResearchType)}
              aria-describedby={`${ids}-type-hint`}
            >
              {RESEARCH_TYPES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <p id={`${ids}-type-hint`} className="mt-1.5 text-xs text-muted-foreground">
              {research.hint}
            </p>
            {typeChanged && (
              <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs text-foreground">
                {tr(
                  "Les moteurs recommandés (onglet Règles) et la lecture des graphiques du rapport suivront ce nouveau type. Vos données, votre dictionnaire et les règles déjà en place ne changent pas : désactivez-les ou appliquez d'autres moteurs si besoin.",
                  "Recommended engines (Rules tab) and report chart reading will follow this new type. Your data, codebook and existing rules do not change: turn them off or apply other engines if needed.",
                )}
              </p>
            )}
          </div>
          <div>
            <LabelWithHelp htmlFor={`${ids}-discipline`} help={HELP.onboarding.discipline}>
              {tr("Discipline", "Field")}
            </LabelWithHelp>
            <Input id={`${ids}-discipline`} value={discipline} onChange={(e) => setDiscipline(e.target.value)} />
          </div>
          <div>
            <LabelWithHelp htmlFor={`${ids}-description`} help={HELP.onboarding.description}>
              {tr("Objectif de l'étude", "Study objective")}
            </LabelWithHelp>
            <Textarea id={`${ids}-description`} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {tr("Annuler", "Cancel")}
            </Button>
            <Button type="submit" variant="accent">
              {tr("Enregistrer", "Save")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
