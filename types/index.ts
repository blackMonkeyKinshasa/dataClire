import type { CleanData } from "@/lib/engine/result";
import type { ColumnarTable } from "@/lib/engine/table";

export type VariableType =
  | "numeric"
  | "categorical"
  | "text"
  | "date"
  | "id"
  | "binary";

export type VariableRole =
  | "ID"
  | "Demographic"
  | "Anthropometry"
  | "Economic"
  | "Socioeconomic"
  | "Outcome"
  | "Experimental"
  | "Ethics"
  | "Other";

export type PlanId = "free" | "pro" | "team";
export type BillingInterval = "monthly" | "annual";
export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "expired";
export type CodeLang = "r" | "stata" | "python" | "spss";
export type WorkbenchTab =
  | "import"
  | "eda"
  | "data"
  | "codebook"
  | "rules"
  | "script"
  | "audit"
  | "report"
  | "export";
export type OutlierMethod = "iqr" | "zscore";
export type DataSource =
  | "csv"
  | "xlsx"
  | "kobo"
  | "odk"
  | "redcap"
  | "qualtrics"
  | "collect"
  | "sample"
  /** Projet créé sans données : l'import se fait plus tard, depuis le projet. */
  | "empty";

export type CellValue = string | number | boolean | null;

export type DataRow = {
  _id: number;
  _anomalies: string[];
  _flags: string[];
  [key: string]: CellValue | number | string[];
};

export interface CodebookVariable {
  name: string;
  label: string;
  type: VariableType;
  role: VariableRole;
  min?: number | null;
  max?: number | null;
  missingValues: Array<string | number>;
  categories?: string[];
  /**
   * Gardée dans la base propre (export CSV / Excel, scripts) et visible dans le rapport.
   * Absent = oui. `false` : la colonne reste dans le projet (règles, calculs) sans sortir.
   */
  exported?: boolean;
}

/*
 * Listes à l'exécution : elles doivent rester identiques aux énumérations du schéma
 * `packages/pipeline-spec/schema/pipeline.v1.schema.json` (vérifié par spec.test.ts).
 */
export const RULE_KINDS = [
  "required",
  "sentinel",
  "range",
  "equals",
  "outlier_iqr",
  "outlier_z",
  "duplicate",
  "consent",
  "repeat_diff",
  "panel_delta",
  "logic_if",
  "who_flag",
  "cross_compare",
  "diff_range",
  "date_order",
  "date_window",
  "skip_logic",
  "digit_heaping",
  "below_lod",
] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export const RULE_ACTIONS = ["recode_missing", "flag", "drop", "winsorize", "dedupe"] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number];

export interface CleaningRule {
  id: string;
  name: string;
  kind: RuleKind;
  targetVar: string;
  action: RuleAction;
  params: Record<string, string | number | boolean | Array<string | number>>;
  active: boolean;
}

export type LogicOp = "eq" | "neq" | "lt" | "gt" | "lte" | "gte" | "missing" | "not_missing";

export const DERIVED_KINDS = [
  "lag_delta",
  "lag_pct",
  "first_by_id",
  "last_by_id",
  "cut_bin",
  "date_diff",
  "who_zscore",
  "gain_kgd",
  "cmam_status",
  "formula",
] as const;
export type DerivedKind = (typeof DERIVED_KINDS)[number];

export type CompareOp = "eq" | "neq" | "lt" | "gt" | "lte" | "gte";

export type RuleEngineId =
  | "who_zscore"
  | "nutrition"
  | "program_outcomes"
  | "rutf"
  | "adverse_events"
  | "id_corrections"
  | "vitals"
  | "blood_pressure"
  | "clinical_dates"
  | "skip_logic"
  | "survey_likert"
  | "digit_heaping"
  | "lab_lod";

export interface CellPatch {
  id: string;
  matchVar: string;
  matchValue: string;
  /** Seconde condition facultative (`replace … if id == "12" & visit == 3`). */
  matchVar2?: string;
  matchValue2?: string;
  setVar: string;
  setValue: string;
  /**
   * Duplication (`expand n` de Stata) : chaque ligne qui correspond devient `expand` lignes.
   * `setVar` reçoit le numéro de copie (0 = ligne d'origine, 1, 2…) ; `setValue` est ignoré.
   * Les duplications passent avant les autres corrections.
   */
  expand?: number;
  note?: string;
}

/** Suggestion de valeur manquante à valider (pas encore écrite dans les données). */
export interface CellImputation {
  id: string;
  rowId: number;
  column: string;
  value: string;
  source: "formula" | "group_mode" | "group_median" | "global";
  status: "pending" | "accepted" | "rejected";
}

export interface DerivedVariable {
  id: string;
  name: string;
  label: string;
  kind: DerivedKind;
  sourceVar: string;
  sourceVar2?: string;
  idVar?: string;
  orderVar?: string;
  scale?: number;
  cuts?: number[];
  unit?: "years" | "months" | "days";
  sexVar?: string;
  ageVar?: string;
  ageUnit?: "days" | "months" | "years";
  weightVar?: string;
  heightVar?: string;
  muacVar?: string;
  measureVar?: string;
  oedemaVar?: string;
  /**
   * Méthode des z-scores : « who » (anthro OMS, défaut : HAZ/WAZ/IMC/PB-âge < 60 mois)
   * ou « zscore06 » (Stata, Leroy) : HAZ/WAZ/IMC jusqu'à 61 mois, tables prolongées.
   */
  zscoreMethod?: "who" | "zscore06";
  /** Statut CMAM : colonne WHZ (calculée par les z-scores OMS ou importée). */
  whzVar?: string;
  /** Unité du PB pour le statut CMAM (seuils 115 / 125 mm). */
  muacUnit?: "mm" | "cm";
  /** Formule libre (`kind: "formula"`), ex. `if(missing(poids), NA, poids * 1000)`. */
  expression?: string;
  /** Type du résultat d'une formule libre (déduit à la création). */
  resultType?: "numeric" | "text";
}

/** Trace d'une fusion de bases (`merge m:1`) déjà appliquée aux données brutes. */
export interface JoinRecord {
  id: string;
  createdAt: string;
  /** Nom du fichier de la base liée. */
  source: string;
  leftKey: string;
  rightKey: string;
  how: "left" | "inner";
  conflict: "fill" | "replace" | "suffix";
  /** Colonnes ajoutées (noms finaux). */
  added: string[];
  /** Colonnes déjà présentes, complétées ou remplacées. */
  updated: string[];
  rowsBefore: number;
  rowsAfter: number;
  matchedRows: number;
  unusedKeys: number;
  duplicateKeys: number;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  user: string;
  action: string;
  details: string;
}

/** Valeur d'un champ simple avant / après une modification. */
export interface FieldChange {
  before: unknown;
  after: unknown;
}

/** Éléments d'une liste (règles, dictionnaire…) ajoutés, retirés ou modifiés. */
export interface ListChange {
  added: unknown[];
  removed: Array<{ item: unknown; index: number }>;
  modified: Array<{ before: unknown; after: unknown }>;
}

/** Ce qu'une entrée du journal a changé (voir lib/store/audit-history.ts). */
export interface AuditChangeSet {
  /** Entrées du journal ajoutées par la même action (la première est la plus récente). */
  entryIds: string[];
  fields: Record<string, FieldChange>;
  lists: Record<string, ListChange>;
  /** Taille des données brutes avant / après, si elles ont changé. */
  raw?: { before: { rows: number; columns: number }; after: { rows: number; columns: number }; afterKey: string };
  /** Entrée du journal qui a annulé cette modification. */
  undoneBy?: string;
}

export interface ExportRecord {
  id: string;
  format: string;
  filename: string;
  rows: number;
  createdAt: string;
}

export type ReportBlockKind =
  | "heading"
  | "text"
  | "kpis"
  | "completeness"
  | "histogram"
  | "frequencies"
  | "crosstab"
  | "boxplot"
  | "scatter"
  | "timeline"
  | "stacked"
  | "pyramid"
  | "means"
  | "map"
  | "zscore"
  | "survival"
  | "correlation"
  | "codebook"
  | "rules";

/**
 * Un chiffre du bloc « Indicateurs ». Les indicateurs du jeu (n, p, clean…) n'ont
 * pas de variable ; mean / median / share / filled portent sur `variable`
 * (`value` = la réponse comptée pour share).
 */
export type ReportKpiKind =
  | "n"
  | "p"
  | "clean"
  | "flagged"
  | "anomalies"
  | "rules"
  | "completeness"
  | "derived"
  | "patches"
  | "classified"
  | "gam"
  | "mas"
  | "mam"
  | "mean"
  | "median"
  | "share"
  | "filled";

export interface ReportKpi {
  id: string;
  kind: ReportKpiKind;
  variable?: string;
  value?: string;
  /** Libellé choisi par l'utilisateur ; sinon un libellé automatique. */
  label?: string;
}

/**
 * Transformation d'une colonne entière (conversion d'unités…), appliquée aux données
 * brutes avant les corrections, les z-scores et les règles. `when` : seulement les
 * valeurs au-dessus / en dessous d'un seuil (ex. poids saisis en grammes : > 100).
 */
export type TransformOp = "divide" | "multiply" | "add" | "round";

export interface ColumnTransform {
  id: string;
  variable: string;
  op: TransformOp;
  /** Diviseur, multiplicateur, valeur ajoutée, ou nombre de décimales (round). */
  value: number;
  when?: { op: "gt" | "lt"; value: number };
  /** Ex. « grammes → kg ». */
  note?: string;
}

export interface ReportBlock {
  id: string;
  kind: ReportBlockKind;
  /** Bloc « Indicateurs » : les chiffres choisis, dans l'ordre. Absent = choix par défaut. */
  kpis?: ReportKpi[];
  title?: string;
  body?: string;
  variable?: string;
  variable2?: string;
  /** Troisième variable : couleur / groupe (nuage, carte, survie). */
  variable3?: string;
  /** Liste de variables (complétude : vide = toutes ; corrélations : 2 à 12 numériques). */
  variables?: string[];
  /** Courbe dans le temps : pas de regroupement (absent = automatique). */
  interval?: "day" | "week" | "month";
  /** Pyramide des âges : largeur des tranches (absent = automatique). */
  bandWidth?: number;
  /** Carte : décimales gardées sur les coordonnées (2 ≈ 1 km, défaut ; protège les ménages). */
  precision?: number;
  condensed?: boolean;
  /** Phrases de lecture automatique sous le graphique (absent = oui). */
  insights?: boolean;
}

export interface ReportCondensedGroup {
  id: string;
  name: string;
  variables: string[];
}

export interface ReportDocument {
  title: string;
  subtitle: string;
  authors: string;
  groups: ReportCondensedGroup[];
  featuredVars: string[];
  blocks: ReportBlock[];
}

/**
 * Formulaire KoboToolbox / ODK Central d'où vient le projet : permet de récupérer
 * les nouvelles réponses (« Synchroniser »), à la main ou automatiquement.
 * Les identifiants de connexion n'y sont jamais stockés (voir lib/connectors/credentials.ts).
 */
export interface RemoteLink {
  provider: "kobo" | "odk";
  server: string;
  formId: string;
  formName: string;
  /** Synchronisation automatique tant que le projet est ouvert. */
  auto: boolean;
  intervalMin: number;
  lastSyncAt?: string;
  /** Réponses ajoutées à la dernière synchronisation. */
  lastAdded?: number;
}

export interface DatasetMeta {
  id: string;
  name: string;
  source: DataSource;
  originalFilename?: string;
  rowCount: number;
  columnCount: number;
}

/** Type de recherche choisi à la création (voir lib/engine/research-types.ts). */
export type ResearchType = "nutrition" | "clinique" | "enquete" | "laboratoire" | "autre";

export interface Project {
  id: string;
  name: string;
  discipline: string;
  /** Absent sur les projets d'avant la v2 du stockage : lu comme « nutrition ». */
  researchType?: ResearchType;
  description: string;
  createdAt: string;
  updatedAt: string;
  dataset: DatasetMeta;
  /**
   * Données brutes en stockage colonnaire compact. Jamais sérialisé en JSON :
   * persisté en binaire dans IndexedDB (lib/store/idb-storage.ts).
   */
  raw: ColumnarTable;
  /**
   * Résultat du pipeline, compact (colonnes + listes d'anomalies) : aucune ligne
   * n'est gardée en objets. Recalculé dans un Web Worker, jamais persisté.
   */
  clean: CleanData;
  codebook: CodebookVariable[];
  rules: CleaningRule[];
  derived?: DerivedVariable[];
  /** Fusions de bases déjà intégrées à `raw` (pour l'audit, les scripts et le rapport). */
  joins?: JoinRecord[];
  appliedEngines?: RuleEngineId[];
  patches?: CellPatch[];
  /** Transformations de colonnes entières, dans l'ordre. */
  transforms?: ColumnTransform[];
  /** Formulaire Kobo / ODK lié (synchronisation des nouvelles réponses). */
  remote?: RemoteLink;
  /**
   * Où vivent les données : « local » (cet appareil seulement, défaut) ou « cloud »
   * (copie RAW envoyée dans l'organisation choisie, ADR 0012).
   */
  storage?: StorageMode;
  cloud?: CloudLink;
  /** Budget suivi sans envoyer les données : projet cloud qui ne contient que l'argent. */
  budget?: { orgId: string; projectId: string };
  /** Projet vide créé « dans le cloud » : espace où l'envoyer dès le premier import. */
  cloudTarget?: { id: string; name: string };
  imputations?: CellImputation[];
  auditLog: AuditEntry[];
  /** Détail des modifications des entrées récentes du journal (annulation). */
  auditChanges?: AuditChangeSet[];
  exportHistory: ExportRecord[];
  outlierMethod: OutlierMethod;
  zThreshold: number;
  iqrK: number;
  report?: ReportDocument;
}

export type StorageMode = "local" | "cloud";

/** Identifiants Supabase d'un projet envoyé dans le cloud. */
export interface CloudLink {
  orgId: string;
  orgName: string;
  projectId: string;
  datasetId: string;
  versionId: string;
  /** Dernier enregistrement réussi dans le cloud. */
  syncedAt: string;
  /** Révision de `project_workspaces` lue ou écrite en dernier (ADR 0028). */
  revision?: number;
  /** Empreinte SHA-256 de l'état de travail envoyé en dernier. */
  contentHash?: string;
  /** CSV RAW courant dans le bucket « datasets ». */
  rawSha?: string;
  rawPath?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  institution: string;
  country: string;
  discipline: string;
  /** Format international, facultatif. */
  phone?: string;
  createdAt: string;
}

export interface Subscription {
  plan: PlanId;
  interval: BillingInterval;
  status: SubscriptionStatus;
  currentPeriodEnd: string;
  seats: number;
}

export interface Invoice {
  id: string;
  date: string;
  amount: string;
  status: "paid" | "open" | "failed";
  plan: PlanId;
}
