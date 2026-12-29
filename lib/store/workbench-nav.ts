import { create } from "zustand";
import { rememberLastProject } from "@/lib/modules";
import type { WorkbenchTab } from "@/types";

/**
 * Étape ouverte du projet, partagée entre le menu latéral (AppShell) et l'atelier.
 * Le projet s'y inscrit à l'ouverture et s'en retire en quittant la page.
 */
interface WorkbenchNav {
  project: { id: string; name: string; rows: number } | null;
  tab: WorkbenchTab;
  setTab: (tab: WorkbenchTab) => void;
  /** Étape à ouvrir avec le prochain projet (module choisi à l'accueil). */
  requested: WorkbenchTab | null;
  request: (tab: WorkbenchTab) => void;
  open: (project: { id: string; name: string; rows: number }) => void;
  close: (id: string) => void;
}

export const useWorkbenchNav = create<WorkbenchNav>((set, get) => ({
  project: null,
  tab: "eda",
  setTab: (tab) => set({ tab }),
  requested: null,
  request: (tab) => set({ requested: tab }),
  open: (project) => {
    const { project: current, requested } = get();
    if (current?.id !== project.id) rememberLastProject(project.id);
    if (!requested && current?.id === project.id && current.name === project.name && current.rows === project.rows) return;
    set({ project, tab: requested ?? (current?.id === project.id ? get().tab : "eda"), requested: null });
  },
  close: (id) => {
    if (get().project?.id === id) set({ project: null });
  },
}));
