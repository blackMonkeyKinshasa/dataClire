"use client";

import { FolderKanban, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { Badge, Card } from "@/components/ui/card";
import { PLAN_LIMITS } from "@/lib/plans";
import { useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";

export default function ProjectsPage() {
  const projects = useAppStore((state) => state.projects);
  const subscription = useAppStore((state) => state.subscription);
  const deleteProject = useAppStore((state) => state.deleteProject);
  const plan = PLAN_LIMITS[subscription.plan];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">Projets de recherche</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {projects.length} / {plan.projects} projet(s) · limite {plan.rows.toLocaleString("fr-FR")}{" "}
            lignes · {plan.languages.join(", ").toUpperCase()}
          </p>
        </div>
        <LinkButton href="/app/onboarding" variant="accent">
          <Plus className="size-4" />
          Nouveau projet
        </LinkButton>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {projects.map((project) => (
          <Card key={project.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <FolderKanban className="size-4 text-cyan-500" />
                  <h2 className="font-bold">{project.name}</h2>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>
              </div>
              <Badge tone="indigo">{project.discipline}</Badge>
            </div>
            <div className="mt-4 flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span>{project.rows.length} observations</span>
              <span>{project.codebook.length} variables</span>
              <span>{project.rules.filter((rule) => rule.active).length} règles</span>
              <span>MAJ {formatDateTime(project.updatedAt)}</span>
            </div>
            <div className="mt-4 flex gap-2">
              <LinkButton href={`/app/projects/${project.id}`} size="sm">
                Ouvrir le workbench
              </LinkButton>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => deleteProject(project.id)}
                aria-label={`Supprimer ${project.name}`}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
