"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { FolderPlus, Loader2, Repeat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { apiErrorMessage } from "@/components/collect/admin-api";
import { CollectApiProvider } from "@/components/collect/collect-api";
import { createCloudAdmin, toApiError } from "@/lib/collect/cloud/admin";
import { listenCollectProject } from "@/lib/collect/cloud/live";
import { NEW_ORG, orgSlug, sameName, suggestedOrg } from "@/lib/collect/cloud/orgs";
import { canWriteTo, loadCloudContext, type CloudOrg } from "@/lib/cloud/projects";
import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

const STORAGE_KEY = "dataclira.collect.project";

export type CollectProject = { id: string; name: string; orgId: string; orgName: string };

type State =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; orgs: CloudOrg[]; projects: CollectProject[]; institution: string };

function rememberedProject() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function rememberProject(id: string | null) {
  try {
    if (id) window.localStorage.setItem(STORAGE_KEY, id);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible (navigation privée) : on redemandera le projet.
  }
}

/**
 * Collecte cloud : les enquêtes, enquêteurs et fiches appartiennent à un projet de
 * recherche de l'organisation (Supabase). Le compte connecté suffit : pas de mot de
 * passe superviseur. Rôle « chercheur » au moins dans l'organisation du projet.
 *
 * `surveyId` : page d'une enquête, le projet est celui de l'enquête.
 */
export function CloudCollectGate({
  surveyId,
  children,
}: {
  surveyId?: string;
  children: (project: CollectProject, changeProject: () => void) => ReactNode;
}) {
  const [state, setState] = useState<State>({ phase: "loading" });
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const context = await loadCloudContext();
      if (!context) throw new Error("unauthorized");
      const orgs = context.orgs.filter(canWriteTo);
      const supabase = createClient();
      const profile = await supabase.from("profiles").select("institution").eq("id", context.userId).maybeSingle<{ institution: string | null }>();
      const { data, error } = await supabase
        .from("research_projects")
        .select("id, name, org_id")
        .in("org_id", orgs.map((org) => org.id))
        .is("archived_at", null)
        .order("updated_at", { ascending: false })
        .limit(200)
        .returns<{ id: string; name: string; org_id: string }[]>();
      if (error) throw toApiError(error);
      const names = new Map(orgs.map((org) => [org.id, org.name]));
      const projects = (data ?? []).map((row) => ({ id: row.id, name: row.name, orgId: row.org_id, orgName: names.get(row.org_id) ?? "" }));

      let wanted = rememberedProject();
      if (surveyId) {
        const survey = await supabase.from("surveys").select("project_id").eq("id", surveyId).maybeSingle<{ project_id: string }>();
        if (survey.data) wanted = survey.data.project_id;
      }
      const found = projects.some((project) => project.id === wanted);
      // Enquête ouverte par un lien : « Toutes les enquêtes » revient ensuite à son projet.
      if (surveyId && found) rememberProject(wanted);
      setSelected(found ? wanted : projects.length === 1 ? projects[0].id : null);
      setState({ phase: "ready", orgs, projects, institution: profile.data?.institution?.trim() ?? "" });
    } catch (error) {
      setState({
        phase: "error",
        message:
          error instanceof Error && error.message === "unauthorized"
            ? tr("Session expirée : reconnectez-vous.", "Session expired: sign in again.")
            : apiErrorMessage(error),
      });
    }
  }, [surveyId]);

  useEffect(() => {
    // Chargement initial (appel réseau).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const api = useMemo(() => (selected ? createCloudAdmin(selected) : null), [selected]);

  // Temps réel : l'écran est prévenu de chaque changement du projet (fiches, enquêteurs…).
  const projectReady = state.phase === "ready" && state.projects.some((item) => item.id === selected);
  useEffect(() => {
    if (!selected || !projectReady) return;
    return listenCollectProject(selected);
  }, [selected, projectReady]);

  function choose(id: string | null) {
    rememberProject(id);
    setSelected(id);
  }

  if (state.phase === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {tr("Chargement…", "Loading…")}
      </p>
    );
  }
  if (state.phase === "error") {
    return (
      <Card className="mx-auto max-w-lg space-y-3 p-6">
        <p className="text-sm text-rose-700 dark:text-rose-400">{state.message}</p>
        <Button variant="outline" onClick={() => void load()}>
          {tr("Réessayer", "Try again")}
        </Button>
      </Card>
    );
  }

  const project = state.projects.find((item) => item.id === selected);
  if (!project || !api) {
    return (
      <ProjectPicker
        orgs={state.orgs}
        institution={state.institution}
        projects={state.projects}
        onPick={choose}
        onCreated={async (id) => {
          choose(id);
          await load();
        }}
      />
    );
  }
  return (
    <CollectApiProvider api={api} mode="cloud">
      {children(project, () => choose(null))}
    </CollectApiProvider>
  );
}

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm";

function ProjectPicker({
  orgs,
  institution,
  projects,
  onPick,
  onCreated,
}: {
  orgs: CloudOrg[];
  institution: string;
  projects: CollectProject[];
  onPick: (id: string) => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const [choice, setChoice] = useState(projects[0]?.id ?? "");
  const [name, setName] = useState("");
  const [orgId, setOrgId] = useState(() => suggestedOrg(orgs, institution));
  // Créer l'organisation de l'institution : proposé, jamais imposé (ADR 0020).
  const offerInstitution = Boolean(institution) && !orgs.some((org) => sameName(org.name, institution));
  const [busy, setBusy] = useState(false);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      let target = orgId;
      if (target === NEW_ORG) {
        const created = await supabase.rpc("create_team_organization", { p_name: institution.slice(0, 200), p_slug: orgSlug(institution) });
        if (created.error || !created.data) throw toApiError(created.error);
        target = created.data as string;
        // Si la création du projet échoue, un nouvel essai réutilise cette organisation.
        setOrgId(target);
      }
      const { data, error } = await supabase
        .from("research_projects")
        .insert({ org_id: target, name: name.trim().slice(0, 200), discipline: tr("Collecte terrain", "Field collection") })
        .select("id")
        .single<{ id: string }>();
      if (error || !data) throw toApiError(error);
      toast.success(tr("Projet créé.", "Project created."));
      await onCreated(data.id);
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (!orgs.length && !offerInstitution) {
    return (
      <Card className="mx-auto max-w-lg space-y-2 p-6 text-sm">
        <p className="font-semibold">{tr("Aucune organisation où vous pouvez organiser une collecte.", "No organisation where you can run a data collection.")}</p>
        <p className="text-muted-foreground">
          {tr(
            "Il faut le rôle « chercheur » (ou plus) dans une organisation. Demandez-le à son administrateur.",
            "You need the “researcher” role (or higher) in an organisation. Ask its administrator.",
          )}
        </p>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {projects.length > 0 && (
        <Card className="space-y-4 p-5">
          <h2 className="text-base font-semibold">{tr("Choisir le projet de recherche", "Choose the research project")}</h2>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (choice) onPick(choice);
            }}
          >
            <fieldset className="space-y-1">
              <legend className="sr-only">{tr("Projets", "Projects")}</legend>
              {projects.map((project) => (
                <label key={project.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-cyan-600 has-[:checked]:bg-cyan-500/5">
                  <input
                    type="radio"
                    name="collect-project"
                    value={project.id}
                    className="size-4 accent-cyan-600"
                    checked={choice === project.id}
                    onChange={() => setChoice(project.id)}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{project.name}</span>
                    {orgs.length > 1 && <span className="block truncate text-xs text-muted-foreground">{project.orgName}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
            <Button type="submit" variant="accent" disabled={!choice}>
              {tr("Ouvrir la collecte", "Open the collection")}
            </Button>
          </form>
        </Card>
      )}
      <Card className="space-y-4 p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <FolderPlus className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          {tr("Nouveau projet de collecte", "New collection project")}
        </h2>
        <DismissibleHint id="collect-new-project" variant="inline">
          {tr(
            "Les questionnaires, les enquêteurs et les fiches reçues seront rangés dans ce projet, sur le cloud de l'organisation.",
            "Questionnaires, enumerators and incoming records are kept in this project, in the organisation's cloud.",
          )}
        </DismissibleHint>
        <form onSubmit={create} className="space-y-3">
          <div>
            <Label htmlFor="collect-project-name">{tr("Nom du projet", "Project name")}</Label>
            <Input id="collect-project-name" required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          {(orgs.length > 1 || offerInstitution) && (
            <div>
              <Label htmlFor="collect-project-org">{tr("Espace", "Space")}</Label>
              <select id="collect-project-org" className={selectClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
                {orgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.kind === "personal" ? tr("Espace personnel (vous seul)", "Personal space (only you)") : org.name}
                  </option>
                ))}
                {offerInstitution && (
                  <option value={NEW_ORG}>{tr(`Créer l'organisation « ${institution} » (travail en groupe)`, `Create the “${institution}” organisation (group work)`)}</option>
                )}
              </select>
              {orgId === NEW_ORG && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {tr(
                    "Facultatif : elle sera créée, avec vous comme propriétaire, pour y inviter des collègues par e-mail. Seul, l'espace personnel suffit.",
                    "Optional: it will be created, with you as owner, so you can invite colleagues by email. Alone, the personal space is enough.",
                  )}
                </p>
              )}
            </div>
          )}
          <Button type="submit" variant={projects.length ? "outline" : "accent"} disabled={busy || !name.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FolderPlus className="size-4" aria-hidden />}
            {tr("Créer le projet", "Create the project")}
          </Button>
        </form>
      </Card>
    </div>
  );
}

export function ChangeProjectButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="outline" className="border-primary/60 font-semibold" onClick={onClick}>
      <Repeat className="size-4 text-primary" aria-hidden />
      {tr("Changer de projet", "Change project")}
    </Button>
  );
}
