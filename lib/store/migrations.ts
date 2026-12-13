/**
 * Version et migrations des données sauvegardées localement (Zustand persist).
 *
 * Toute modification du format persisté (types de `Project`, `CleaningRule`…)
 * doit incrémenter `PERSIST_VERSION` et ajouter une étape dans `STEPS`.
 * Sans fonction `migrate`, Zustand ignore un état d'une autre version :
 * les projets des utilisateurs seraient perdus au prochain enregistrement.
 *
 * Les tables brutes (IndexedDB, magasin `tables`) ne passent pas par ici ;
 * l'ancien format `rawRows` est converti par `restoreWorkbench`.
 */

import { labelFor } from "@/lib/engine/infer";

/** Version courante du format persisté. 0 = états enregistrés avant le versionnage. */
export const PERSIST_VERSION = 3;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function arrayOr<T>(value: unknown, fallback: T[] = []): T[] {
  return Array.isArray(value) ? (value as T[]) : fallback;
}

function finiteOr(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * v0 → v1 : formats antérieurs au versionnage, rendus complets et cohérents.
 * - champs optionnels apparus au fil des versions (derived, patches, imputations…)
 * - règles sans `params` / `active`, variables sans `missingValues`
 * - anciens champs de lignes nettoyées en objets (`rows`) retirés
 */
function normalizeProjectV1(input: unknown): Json | null {
  if (!isObject(input) || typeof input.id !== "string") return null;
  const project: Json = { ...input };
  delete project.rows;
  delete project.clean; // recalculé au chargement, jamais persisté

  project.name = typeof project.name === "string" && project.name ? project.name : "Projet sans nom";
  project.discipline = typeof project.discipline === "string" ? project.discipline : "";
  project.description = typeof project.description === "string" ? project.description : "";
  const now = new Date().toISOString();
  project.createdAt = typeof project.createdAt === "string" ? project.createdAt : now;
  project.updatedAt = typeof project.updatedAt === "string" ? project.updatedAt : project.createdAt;

  project.codebook = arrayOr<unknown>(project.codebook)
    .filter((variable): variable is Json => isObject(variable) && typeof variable.name === "string")
    .map((variable) => ({
      ...variable,
      label: typeof variable.label === "string" ? variable.label : variable.name,
      missingValues: arrayOr(variable.missingValues),
    }));

  project.rules = arrayOr<unknown>(project.rules)
    .filter((rule): rule is Json => isObject(rule) && typeof rule.kind === "string")
    .map((rule, index) => ({
      ...rule,
      id: typeof rule.id === "string" ? rule.id : `rule_migrated_${index + 1}`,
      name: typeof rule.name === "string" ? rule.name : String(rule.kind),
      targetVar: typeof rule.targetVar === "string" ? rule.targetVar : "",
      action: typeof rule.action === "string" ? rule.action : "flag",
      params: isObject(rule.params) ? rule.params : {},
      active: rule.active !== false,
    }));

  project.derived = arrayOr(project.derived);
  project.appliedEngines = arrayOr(project.appliedEngines);
  project.patches = arrayOr(project.patches);
  project.imputations = arrayOr(project.imputations);
  project.auditLog = arrayOr(project.auditLog);
  project.exportHistory = arrayOr(project.exportHistory);
  project.outlierMethod = project.outlierMethod === "zscore" ? "zscore" : "iqr";
  project.zThreshold = finiteOr(project.zThreshold, 3);
  project.iqrK = finiteOr(project.iqrK, 1.5);

  if (isObject(project.dataset)) {
    project.dataset = {
      ...project.dataset,
      name: typeof project.dataset.name === "string" ? project.dataset.name : project.name,
    };
  }
  return project;
}

const NUTRITION_ENGINES = new Set(["who_zscore", "nutrition", "program_outcomes", "rutf"]);
const RESEARCH_TYPES = new Set(["nutrition", "clinique", "enquete", "laboratoire", "autre"]);

/**
 * v1 → v2 : type de recherche (`researchType`). Déduit pour les projets existants :
 * « nutrition » si la discipline en parle ou si un moteur nutrition a été appliqué,
 * sinon « autre » (aucun moteur ni dictionnaire n'est modifié).
 */
function addResearchTypeV2(input: unknown): unknown {
  if (!isObject(input)) return input;
  if (typeof input.researchType === "string" && RESEARCH_TYPES.has(input.researchType)) return input;
  const discipline = typeof input.discipline === "string" ? input.discipline : "";
  const engines = arrayOr<unknown>(input.appliedEngines);
  const nutrition =
    /nutri|malnut|anthropo|cmam|muac/i.test(discipline) ||
    engines.some((engine) => typeof engine === "string" && NUTRITION_ENGINES.has(engine));
  return { ...input, researchType: nutrition ? "nutrition" : "autre" };
}

/** Libellé produit par les versions ≤ 2 (majuscule après chaque lettre accentuée). */
function legacyLabel(name: string) {
  return name.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * v2 → v3 : libellés automatiques mal capitalisés (« CatéGorie »). Seuls les libellés
 * restés identiques à l'ancien calcul sont refaits ; un libellé saisi à la main est gardé.
 */
function repairLabelsV3(input: unknown): unknown {
  if (!isObject(input)) return input;
  const codebook = arrayOr<unknown>(input.codebook).map((variable) => {
    if (!isObject(variable) || typeof variable.name !== "string") return variable;
    if (variable.label !== legacyLabel(variable.name)) return variable;
    return { ...variable, label: labelFor(variable.name) };
  });
  return { ...input, codebook };
}

const STEPS: Record<number, (state: Json) => Json> = {
  // 0 → 1
  0: (state) => ({
    ...state,
    invoices: arrayOr(state.invoices),
    projects: arrayOr(state.projects)
      .map(normalizeProjectV1)
      .filter((project): project is Json => project !== null),
  }),
  // 1 → 2
  1: (state) => ({ ...state, projects: arrayOr(state.projects).map(addResearchTypeV2) }),
  // 2 → 3
  2: (state) => ({ ...state, projects: arrayOr(state.projects).map(repairLabelsV3) }),
};

/**
 * Amène un état persisté de `fromVersion` à `PERSIST_VERSION`.
 * Un état d'une version plus récente (retour à une ancienne version de l'app) est
 * conservé tel quel : mieux vaut un champ inconnu qu'un projet effacé.
 */
export function migratePersistedState(persisted: unknown, fromVersion: number): Json {
  let state: Json = isObject(persisted) ? { ...persisted } : {};
  if (fromVersion > PERSIST_VERSION) {
    console.warn(
      `DataClira: données enregistrées par une version plus récente (v${fromVersion} > v${PERSIST_VERSION}).`,
    );
    return state;
  }
  for (let version = Math.max(0, fromVersion); version < PERSIST_VERSION; version += 1) {
    const step = STEPS[version];
    if (step) state = step(state);
  }
  // Une clé `undefined` écraserait la valeur par défaut du store lors de la fusion.
  for (const key of Object.keys(state)) if (state[key] === undefined) delete state[key];
  return state;
}
