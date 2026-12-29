"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { hasCloudAccount } from "@/lib/auth/account";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { applyAuthUser } from "@/lib/auth/session";
import { listCloudProjects } from "@/lib/cloud/projects";
import { tr } from "@/lib/i18n";
import { currentProject, lastProjectId, moduleTab } from "@/lib/modules";
import { isEmptyProject, useAppStore } from "@/lib/store/app-store";
import { useWorkbenchNav } from "@/lib/store/workbench-nav";
import { createClient } from "@/lib/supabase/client";

/**
 * Aiguillage d'un module de l'accueil : pas connecté → connexion ; connecté sans projet →
 * nouveau projet ; sinon → ce module dans le projet courant.
 */
export default function ModulePage() {
  const router = useRouter();
  const hydrated = useAppStore((state) => state.hydrated);

  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    async function resolve() {
      const params = new URLSearchParams(window.location.search);
      if (isCloudAuthEnabled()) {
        const { data } = await createClient().auth.getUser();
        if (!data.user || data.user.is_anonymous) {
          return `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        }
        // Espace local de ce compte ouvert avant de chercher ses projets (ADR 0028).
        await applyAuthUser(data.user);
      }
      const { projects, user } = useAppStore.getState();
      const project = currentProject(projects, lastProjectId());
      if (project) {
        // Projet encore vide : pas d'étapes, la page propose l'import.
        if (!isEmptyProject(project)) useWorkbenchNav.getState().request(moduleTab(params.get("m")));
        return `/app/projects/${project.id}`;
      }
      // Autre ordinateur : les projets du cloud s'ouvrent depuis la liste des projets.
      const remote = hasCloudAccount(user) ? await listCloudProjects().catch(() => []) : [];
      return remote.some((item) => item.dataset?.path) ? "/app" : "/app/onboarding";
    }
    void resolve().then((target) => {
      if (active) router.replace(target);
    });
    return () => {
      active = false;
    };
  }, [hydrated, router]);

  return (
    <p className="text-sm text-muted-foreground" role="status">
      {tr("Ouverture du module…", "Opening the module…")}
    </p>
  );
}
