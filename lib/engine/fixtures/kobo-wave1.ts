import type { CodebookVariable, CleaningRule } from "@/types";

/**
 * Configuration « chercheur » de l'ancien jeu d'exemple `public/samples/kobo_wave1.csv`
 * (enquête multi-pays). Conservée comme fixture de test : elle couvre des cas
 * génériques (revenu, Likert, consentement) hors du domaine nutrition.
 */
export const SURVEY_CODEBOOK: CodebookVariable[] = [
  { name: "subject_id", label: "Identifiant du participant", type: "id", role: "ID", missingValues: ["NA", ""] },
  { name: "uuid", label: "Identifiant unique universel", type: "id", role: "ID", missingValues: [] },
  { name: "country", label: "Pays d'étude", type: "categorical", role: "Demographic", missingValues: ["NA", "Unknown"] },
  { name: "age", label: "Âge révolu (années)", type: "numeric", role: "Demographic", min: 0, max: 120, missingValues: [-99, 999] },
  { name: "gender", label: "Genre déclaré", type: "categorical", role: "Demographic", missingValues: ["NA"] },
  { name: "income_usd", label: "Revenu mensuel estimé ($)", type: "numeric", role: "Economic", min: 0, max: 20000, missingValues: [-999] },
  { name: "education_years", label: "Années de scolarité", type: "numeric", role: "Socioeconomic", min: 0, max: 30, missingValues: [] },
  { name: "score_satisfaction", label: "Échelle de Likert (1-5)", type: "numeric", role: "Outcome", min: 1, max: 5, missingValues: [] },
  { name: "treatment_group", label: "Bras d'intervention", type: "categorical", role: "Experimental", missingValues: [] },
  { name: "consent_given", label: "Consentement éclairé signalé", type: "binary", role: "Ethics", missingValues: [] },
  { name: "survey_date", label: "Date d'enquête", type: "date", role: "Other", missingValues: [] },
];

export const SURVEY_RULES: CleaningRule[] = [
  {
    id: "RULE-01",
    name: "Standardisation des valeurs manquantes (âge)",
    kind: "sentinel",
    targetVar: "age",
    action: "recode_missing",
    params: { values: [-99, 999] },
    active: true,
  },
  {
    id: "RULE-02",
    name: "Validation biologique de l'âge",
    kind: "range",
    targetVar: "age",
    action: "flag",
    params: { min: 0, max: 120 },
    active: true,
  },
  {
    id: "RULE-03",
    name: "Outliers de revenu (IQR)",
    kind: "outlier_iqr",
    targetVar: "income_usd",
    action: "flag",
    params: { k: 1.5 },
    active: true,
  },
  {
    id: "RULE-04",
    name: "Conformité éthique du consentement",
    kind: "consent",
    targetVar: "consent_given",
    action: "flag",
    params: { equals: 0 },
    active: true,
  },
  {
    id: "RULE-05",
    name: "Détection des doublons d'identifiant",
    kind: "duplicate",
    targetVar: "subject_id",
    action: "flag",
    params: { columns: ["subject_id"] },
    active: true,
  },
];
