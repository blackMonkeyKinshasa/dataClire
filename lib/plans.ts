import type { CodeLang, PlanId } from "@/types";

export const PLAN_LIMITS: Record<
  PlanId,
  {
    label: string;
    projects: number;
    rows: number;
    languages: CodeLang[];
    cloudStorage: boolean;
    teamSeats: number;
    priceMonthly: number;
    priceAnnual: number;
    description: string;
  }
> = {
  free: {
    label: "Gratuit",
    projects: 3,
    rows: 25_000,
    languages: ["r"],
    cloudStorage: false,
    teamSeats: 1,
    priceMonthly: 0,
    priceAnnual: 0,
    description: "Découvrir le workbench en local (gros CSV/Excel de terrain).",
  },
  pro: {
    label: "Chercheur Pro",
    projects: 50,
    rows: 250_000,
    languages: ["r", "stata", "python", "spss"],
    cloudStorage: true,
    teamSeats: 1,
    priceMonthly: 29,
    priceAnnual: 290,
    description: "Pour les chercheurs indépendants et les post-docs.",
  },
  team: {
    label: "Équipe / Institution",
    projects: 500,
    rows: 2_000_000,
    languages: ["r", "stata", "python", "spss"],
    cloudStorage: true,
    teamSeats: 10,
    priceMonthly: 99,
    priceAnnual: 990,
    description: "Licences groupées pour laboratoires et universités.",
  },
};

export function canUseLanguage(plan: PlanId, lang: CodeLang) {
  return PLAN_LIMITS[plan].languages.includes(lang);
}

export function isOverRowLimit(plan: PlanId, rows: number) {
  return rows > PLAN_LIMITS[plan].rows;
}

export function isOverProjectLimit(plan: PlanId, count: number) {
  return count >= PLAN_LIMITS[plan].projects;
}
