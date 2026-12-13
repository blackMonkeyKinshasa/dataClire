import { create } from "zustand";
import type { WorkbenchTab } from "@/types";

/**
 * Étape ouverte du projet, partagée entre le menu latéral (AppShell) et l'atelier.
 * Le projet s'y inscrit à l'ouverture et s'en retire en quittant la page.
 */
interface WorkbenchNav {
  project: { id: string; name: string; rows: number } | null;
  tab: WorkbenchTab;
  setTab: (tab: WorkbenchTab) => void;
  open: (project: { id: string; name: string; rows: number }) => void;
  close: (id: string) => void;
}

export const useWorkbenchNav = create<WorkbenchNav>((set, get) => ({
  project: null,
  tab: "eda",
  setTab: (tab) => set({ tab }),
  open: (project) => {
    const current = get().project;
    if (current?.id === project.id && current.name === project.name && current.rows === project.rows) return;
    set({ project, tab: current?.id === project.id ? get().tab : "eda" });
  },
  close: (id) => {
    if (get().project?.id === id) set({ project: null });
  },
}));
