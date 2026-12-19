"use client";

import { useId, useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { LabelWithHelp } from "@/components/ui/field-help";
import { Input, Textarea } from "@/components/ui/input";
import { HELP } from "@/lib/help/copy";
import { tr } from "@/lib/i18n";
import { projectResearchType, RESEARCH_TYPES, researchTypeMeta } from "@/lib/engine/research-types";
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
  const currentType = projectResearchType(project.researchType);
  const [name, setName] = useState(project.name);
  const [researchType, setResearchType] = useState<ResearchType>(currentType);
  const [discipline, setDiscipline] = useState(project.discipline);
  const [description, setDescription] = useState(project.description);
  const ids = useId();
  const research = researchTypeMeta(researchType);
  const typeChanged = researchType !== currentType;

  const [confirmDialog, confirm] = useConfirm();
  const dirty =
    name !== project.name || researchType !== currentType || discipline !== project.discipline || description !== project.description;

  // Échap ou geste « retour » : rien n'est perdu sans accord.
  async function dismiss() {
    if (
      dirty &&
      !(await confirm({
        title: tr("Abandonner les modifications ?", "Discard the changes?"),
        body: tr("Les modifications du projet ne sont pas enregistrées.", "The project changes are not saved."),
        confirmLabel: tr("Abandonner", "Discard"),
        destructive: true,
      }))
    ) {
      return;
    }
    onClose();
  }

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
    // Formulaire : pas de fermeture par clic extérieur (closedBy par défaut).
    <Modal labelledBy={`${ids}-title`} onDismiss={() => void dismiss()}>
      <Card className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 shadow-2xl">
        <form onSubmit={submit} className="space-y-4">
          <h1 id={`${ids}-title`} className="text-base font-semibold">
            {tr("Modifier le projet", "Edit the project")}
          </h1>
          <div>
            <LabelWithHelp htmlFor={`${ids}-name`} help={HELP.onboarding.name}>
              {tr("Nom du projet", "Project name")}
            </LabelWithHelp>
            <Input id={`${ids}-name`} required value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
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
      {confirmDialog}
    </Modal>
  );
}
