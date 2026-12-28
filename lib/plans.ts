import { HARD_ROW_CAP } from "@/lib/engine/limits";
import { isSaasEnabled } from "@/lib/saas/mode";
import type { CodeLang, PlanId } from "@/types";

const ALL_LANGUAGES: CodeLang[] = ["r", "stata", "python", "spss"];

export const PLAN_LIMITS: Record<
  PlanId,
  {
    label: string;
    projects: number;
    rows: number;
    languages: CodeLang[];
    cloudStorage: boolean;
    teamSeats: number;
    /** Dollars américains, pour toute la durée `months`. */
    price: number;
    /** Durée couverte par le prix ; null = sans fin. */
    months: number | null;
    description: string;
  }
> = {
  free: {
    label: "Gratuit",
    projects: 1,
    rows: 25_000,
    languages: ["r"],
    cloudStorage: false,
    teamSeats: 1,
    price: 0,
    months: null,
    description: "Découvrir le workbench en local (gros CSV/Excel de terrain).",
  },
  pro: {
    label: "Étude",
    projects: 1,
    rows: 250_000,
    languages: ["r", "stata", "python", "spss"],
    cloudStorage: true,
    teamSeats: 10,
    price: 390,
    months: 6,
    description: "Une enquête, une thèse financée ou un consultant.",
  },
  team: {
    label: "Organisation",
    projects: 500,
    rows: 2_000_000,
    languages: ["r", "stata", "python", "spss"],
    cloudStorage: true,
    teamSeats: 50,
    price: 1990,
    months: 12,
    description: "ONG, laboratoires et universités.",
  },
};

/**
 * Limites réellement appliquées. SaaS en pause : aucun quota de projets,
 * lignes plafonnées seulement par la limite technique HARD_ROW_CAP, tous les langages.
 */
export function effectiveLimits(plan: PlanId) {
  if (!isSaasEnabled()) {
    return { projects: Number.POSITIVE_INFINITY, rows: HARD_ROW_CAP, languages: ALL_LANGUAGES };
  }
  const limits = PLAN_LIMITS[plan];
  return { projects: limits.projects, rows: Math.min(limits.rows, HARD_ROW_CAP), languages: limits.languages };
}

export function canUseLanguage(plan: PlanId, lang: CodeLang) {
  return effectiveLimits(plan).languages.includes(lang);
}

export function isOverRowLimit(plan: PlanId, rows: number) {
  return rows > effectiveLimits(plan).rows;
}

export function isOverProjectLimit(plan: PlanId, count: number) {
  return count >= effectiveLimits(plan).projects;
}
