/**
 * Type de recherche choisi à la création du projet. Il décide :
 * - des moteurs de règles mis en avant (« recommandés ») dans le catalogue ;
 * - des moteurs appliqués d'office (nutrition seulement) ;
 * - des plages plausibles enfant 6–59 mois dans le dictionnaire (nutrition seulement).
 * Les autres moteurs restent toujours disponibles dans le catalogue.
 */
import { withEnglish } from "@/lib/i18n";
import type { ResearchType, RuleEngineId } from "@/types";

export interface ResearchTypeMeta {
  id: ResearchType;
  label: string;
  /** Une phrase simple, affichée sous le sélecteur. */
  hint: string;
  /** Discipline proposée par défaut (champ libre, modifiable). */
  discipline: string;
  recommended: RuleEngineId[];
}

/** Type proposé à la création d'un projet : neutre, DataClira sert à toute recherche. */
export const DEFAULT_RESEARCH_TYPE: ResearchType = "autre";

/**
 * Type d'un projet créé avant l'enregistrement du type de recherche : c'était
 * alors toujours la malnutrition infantile. Ces projets gardent leur comportement.
 */
export const LEGACY_RESEARCH_TYPE: ResearchType = "nutrition";

export function projectResearchType(id: ResearchType | undefined): ResearchType {
  return id ?? LEGACY_RESEARCH_TYPE;
}

export const RESEARCH_TYPES: ResearchTypeMeta[] = [
  {
    id: "nutrition",
    label: "Malnutrition infantile (6–59 mois)",
    hint: "Dépistage PB, poids, taille, œdèmes. Z-scores OMS et statut MAS / MAM calculés automatiquement.",
    discipline: "Nutrition infantile",
    recommended: ["who_zscore", "program_outcomes", "nutrition", "rutf", "digit_heaping", "id_corrections"],
  },
  {
    id: "clinique",
    label: "Suivi clinique ou essai",
    hint: "Constantes vitales, tension, dates de visite, effets indésirables.",
    discipline: "Recherche clinique",
    recommended: ["vitals", "blood_pressure", "clinical_dates", "adverse_events", "lab_lod", "id_corrections"],
  },
  {
    id: "enquete",
    label: "Enquête ou questionnaire",
    hint: "Questions filtrées (sauts), échelles d'accord, âges arrondis.",
    discipline: "Enquête de terrain",
    recommended: ["skip_logic", "survey_likert", "digit_heaping", "id_corrections"],
  },
  {
    id: "laboratoire",
    label: "Résultats de laboratoire",
    hint: "Valeurs sous la limite de détection (« < 0,5 »), dates de prélèvement.",
    discipline: "Biologie / laboratoire",
    recommended: ["lab_lod", "clinical_dates", "id_corrections"],
  },
  {
    id: "autre",
    label: "Autre type de données",
    hint: "Contrôles généraux : doublons, identifiants, valeurs arrondies.",
    discipline: "",
    recommended: ["id_corrections", "digit_heaping"],
  },
];

const RESEARCH_EN: Record<ResearchType, Pick<ResearchTypeMeta, "label" | "hint" | "discipline">> = {
  nutrition: {
    label: "Child malnutrition (6–59 months)",
    hint: "MUAC, weight, height and oedema screening. WHO z-scores and SAM / MAM status computed automatically.",
    discipline: "Child nutrition",
  },
  clinique: {
    label: "Clinical follow-up or trial",
    hint: "Vital signs, blood pressure, visit dates, adverse events.",
    discipline: "Clinical research",
  },
  enquete: {
    label: "Survey or questionnaire",
    hint: "Filtered (skipped) questions, agreement scales, rounded ages.",
    discipline: "Field survey",
  },
  laboratoire: {
    label: "Laboratory results",
    hint: "Values below the detection limit (“< 0.5”), sampling dates.",
    discipline: "Biology / laboratory",
  },
  autre: {
    label: "Other kind of data",
    hint: "General checks: duplicates, IDs, rounded values.",
    discipline: "",
  },
};

for (const item of RESEARCH_TYPES) withEnglish(item, RESEARCH_EN[item.id]);

export function researchTypeMeta(id: ResearchType | undefined): ResearchTypeMeta {
  return RESEARCH_TYPES.find((item) => item.id === id) ?? RESEARCH_TYPES[0];
}

export function isResearchType(value: unknown): value is ResearchType {
  return typeof value === "string" && RESEARCH_TYPES.some((item) => item.id === value);
}

/** Plages « enfant 6–59 mois » et moteurs appliqués d'office : nutrition seulement. */
export function usesChildNutritionDefaults(id: ResearchType | undefined) {
  return projectResearchType(id) === "nutrition";
}
