"use client";
import { toCountryCode } from "@/lib/countries";
import { isOverTrialLimit, TRIAL_MAX_PROJECTS } from "@/lib/auth/account";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { APP_PERSIST_KEY } from "@/lib/brand";
import { pipelineScheduler } from "@/lib/engine/client";
import { applyColumnMapping, type ColumnRename } from "@/lib/engine/column-map";
import { inferCodebookFromTable } from "@/lib/engine/infer";
import { joinTables, type JoinOptions } from "@/lib/engine/join";
import { formulaColumns, parseFormula } from "@/lib/engine/formula";
import { changeSetFor, checkUndo, recordAuditChanges, revertChangeSet } from "@/lib/store/audit-history";
import { DEFAULT_RESEARCH_TYPE, projectResearchType, researchTypeMeta, usesChildNutritionDefaults } from "@/lib/engine/research-types";
import { buildEngine, engineById, type EngineMapping } from "@/lib/engine/engines";
import { codebookForDerived, derivedOutputNames } from "@/lib/engine/panel";
import { suggestImputations } from "@/lib/engine/impute";
import { emptyClean, hasAnomaly, isAlertAt } from "@/lib/engine/result";
import {
  cellById,
  dropColumns,
  emptyTable,
  sampleRows,
  sliceTable,
  tableFromRows,
  type ColumnarTable,
} from "@/lib/engine/table";
import { defaultRulesFromCodebook, ensureIdRequiredRules } from "@/lib/engine/wrangle";
import { PLAN_LIMITS, effectiveLimits, isOverProjectLimit, isOverRowLimit } from "@/lib/plans";
import { createSampleProject, SAMPLE_PROJECT_ID } from "@/lib/sample-data";
import {
  createIdbStorage,
  deleteTable,
  loadTable,
  moveWorkspace,
  saveTable,
} from "@/lib/store/idb-storage";
import { LEGACY_WORKSPACE, ownsLegacyWorkspace, workspaceName } from "@/lib/store/workspace";
import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { migratePersistedState, PERSIST_VERSION } from "@/lib/store/migrations";
import { formatNumber, getLocale, subscribeLocale, tr, type Locale } from "@/lib/i18n";
import { nowIso, uid } from "@/lib/utils";
import type {
  ResearchType,
  ColumnTransform,
  CellImputation,
  CleaningRule,
  CodebookVariable,
  DataRow,
  CellPatch,
  DataSource,
  DerivedVariable,
  Invoice,
  JoinRecord,
  PlanId,
  RemoteLink,
  Project,
  RuleEngineId,
  Subscription,
  UserProfile,
} from "@/types";
import { combineColumns, combinePreview } from "@/lib/engine/combine";

/** État du calcul en arrière-plan d'un projet (non persisté). */
export interface PipelineStatus {
  state: "running" | "idle" | "error";
  ms?: number;
  error?: string;
}

/** Données d'un import, quelle que soit la source. */
export type DatasetInput = {
  table: ColumnarTable;
  /** Lignes du fichier source (peut dépasser la table si la lecture a été plafonnée). */
  totalRows?: number;
  codebook?: CodebookVariable[];
  /** Dictionnaire déjà exact (ex. questionnaire de collecte) : utilisé tel quel. */
  trustedCodebook?: boolean;
  source: DataSource;
  filename?: string;
  truncateToLimit?: boolean;
  /** Formulaire Kobo / ODK d'origine, pour la synchronisation. */
  remote?: RemoteLink;
};

export type ImportResult =
  | { ok: true; project: Project; truncated?: boolean }
  | { ok: false; error: string; canTruncate?: boolean; maxRows?: number; rowCount?: number };

interface AppState {
  user: UserProfile | null;
  subscription: Subscription;
  invoices: Invoice[];
  projects: Project[];
  /** Vrai quand métadonnées ET tables brutes sont restaurées. */
  hydrated: boolean;
  pipeline: Record<string, PipelineStatus>;
  setHydrated: (value: boolean) => void;
  signIn: (profile: Partial<UserProfile> & { email: string }) => void;
  signOut: () => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  deleteAccount: () => void;
  changePlan: (plan: PlanId, interval?: Subscription["interval"]) => string | null;
  createProject: (
    input: DatasetInput & {
      name: string;
      discipline: string;
      /** Type de recherche (défaut : malnutrition infantile). */
      researchType?: ResearchType;
      description: string;
      /** Projet vide destiné au cloud : envoyé au premier import. */
      cloudTarget?: Project["cloudTarget"];
    },
  ) => ImportResult;
  /** Premier import dans un projet créé sans données (`dataset.source === "empty"`). */
  fillProject: (id: string, input: DatasetInput) => ImportResult;
  updateProject: (id: string, updater: (project: Project) => Project) => void;
  deleteProject: (id: string) => void;
  recompute: (id: string) => void;
}

/** Projet créé sans données : rien à nettoyer tant qu'un import n'a pas eu lieu. */
export function isEmptyProject(project: Pick<Project, "dataset">) {
  return project.dataset.source === "empty";
}

/** Limite de lignes, dictionnaire, règles et entrée de journal d'un import. */
function prepareDataset(
  { table, totalRows, codebook: inferred, trustedCodebook, source, filename, truncateToLimit, remote }: DatasetInput,
  name: string,
  researchType: ResearchType,
  planId: PlanId,
) {
  const plan = { ...PLAN_LIMITS[planId], ...effectiveLimits(planId) };
  const maxRows = plan.rows;
  const sourceRows = Math.max(totalRows ?? table.rowCount, table.rowCount);
  let working = table;
  let truncated = false;
  if (isOverRowLimit(planId, sourceRows)) {
    if (!truncateToLimit) {
      return {
        ok: false as const,
        error: tr(
          `Ce fichier (${formatNumber(sourceRows)} lignes) dépasse la limite de ${formatNumber(maxRows)} du plan ${plan.label}.`,
          `This file (${formatNumber(sourceRows)} rows) exceeds the ${formatNumber(maxRows)}-row limit of the ${plan.label} plan.`,
        ),
        canTruncate: true,
        maxRows,
        rowCount: sourceRows,
      };
    }
    working = sliceTable(table, maxRows);
    truncated = true;
  }
  const childDefaults = usesChildNutritionDefaults(researchType);
  // Le dictionnaire du worker porte les plages enfant : ré-inféré sans elles hors nutrition.
  const codebook =
    inferred && working === table && (childDefaults || trustedCodebook)
      ? inferred
      : inferCodebookFromTable(working, { childRanges: childDefaults });
  const truncateNote = truncated
    ? tr(` Import tronqué à ${formatNumber(maxRows)} lignes (limite plan).`, ` Import cut at ${formatNumber(maxRows)} rows (plan limit).`)
    : "";
  return {
    ok: true as const,
    truncated,
    part: {
      dataset: {
        id: uid("ds"),
        name: (filename || name).replace(/\.[^.]+$/, ""),
        source,
        originalFilename: filename,
        rowCount: working.rowCount,
        columnCount: codebook.length,
      },
      raw: working,
      codebook,
      rules: defaultRulesFromCodebook(codebook),
      ...(remote ? { remote: { ...remote, lastSyncAt: nowIso(), lastAdded: working.rowCount } } : {}),
    },
    entry:
      source === "empty"
        ? {
            action: tr("Création du projet", "Project created"),
            details: tr("Projet vide, sans données.", "Empty project, no data."),
          }
        : {
            action: tr("Importation du jeu de données", "Dataset import"),
            details: tr(`${working.rowCount} lignes, ${codebook.length} variables, source ${source}.${truncateNote}`, `${working.rowCount} rows, ${codebook.length} variables, source ${source}.${truncateNote}`),
          },
  };
}

const defaultSubscription: Subscription = {
  plan: "free",
  interval: "monthly",
  status: "active",
  currentPeriodEnd: "2026-11-21T10:00:00.000Z",
  seats: 1,
};

function log(project: Project, action: string, details: string, user = "Research_User"): Project {
  return {
    ...project,
    updatedAt: nowIso(),
    auditLog: [
      {
        id: uid("log"),
        timestamp: nowIso(),
        user,
        action,
        details,
      },
      ...project.auditLog,
    ],
  };
}

type PersistedState = Pick<AppState, "user" | "subscription" | "invoices" | "projects">;
const persistStorage = createIdbStorage<PersistedState>();

/** État d'un compte qui n'a encore rien enregistré sur cet appareil. */
function freshAccountState(): PersistedState {
  return { user: null, subscription: defaultSubscription, invoices: [], projects: [createSampleProject()] };
}

export const useAppStore = create<AppState>()(
  persist<AppState, [], [], PersistedState>(
    (set, get) => ({
      user: null,
      subscription: defaultSubscription,
      invoices: [
        {
          id: "inv_demo_001",
          date: "2026-10-01T10:00:00.000Z",
          amount: "0,00 €",
          status: "paid",
          plan: "free",
        },
      ],
      projects: [createSampleProject()],
      hydrated: false,
      pipeline: {},
      setHydrated: (value) => set({ hydrated: value }),
      signIn: (profile) =>
        set({
          user: {
            id: profile.id || uid("usr"),
            email: profile.email,
            fullName: profile.fullName || profile.email.split("@")[0],
            institution: profile.institution || "Laboratoire indépendant",
            country: toCountryCode(profile.country),
            discipline: profile.discipline || "Sciences sociales",
            createdAt: profile.createdAt || nowIso(),
          },
        }),
      signOut: () => set({ user: null }),
      updateProfile: (patch) => {
        const user = get().user;
        if (!user) return;
        set({ user: { ...user, ...patch } });
      },
      deleteAccount: () => {
        const ids = get().projects.map((project) => project.id);
        set({
          user: null,
          projects: [],
          pipeline: {},
          subscription: defaultSubscription,
          invoices: [],
        });
        // Effacement des données brutes locales de ce compte (RGPD) ; les autres comptes
        // de ce navigateur gardent les leurs.
        for (const id of ids) void deleteTable(id).catch((error) => console.error("DataClira: effacement local incomplet", error));
      },
      changePlan: (plan, interval = "monthly") => {
        const period = interval === "annual" ? 365 : 30;
        const amount =
          interval === "annual"
            ? `${PLAN_LIMITS[plan].priceAnnual},00 €`
            : `${PLAN_LIMITS[plan].priceMonthly},00 €`;
        set({
          subscription: {
            plan,
            interval,
            status: "active",
            currentPeriodEnd: new Date(Date.now() + period * 86400000).toISOString(),
            seats: PLAN_LIMITS[plan].teamSeats,
          },
          invoices: [
            {
              id: uid("inv"),
              date: nowIso(),
              amount: plan === "free" ? "0,00 €" : amount,
              status: "paid",
              plan,
            },
            ...get().invoices,
          ],
        });
        return null;
      },
      createProject: ({ name, discipline, researchType = DEFAULT_RESEARCH_TYPE, description, cloudTarget, ...input }) => {
        const { subscription, projects, user } = get();
        // Essai sans compte : un seul projet à soi (le projet démo ne compte pas).
        if (isOverTrialLimit(user, projects)) {
          return {
            ok: false,
            error: tr(
              `L'essai sans compte est limité à ${TRIAL_MAX_PROJECTS} projet. Créez un compte gratuit pour continuer : votre projet est conservé.`,
              `The no-account trial is limited to ${TRIAL_MAX_PROJECTS} project. Create a free account to continue: your project is kept.`,
            ),
          };
        }
        if (isOverProjectLimit(subscription.plan, projects.length)) {
          const plan = { ...PLAN_LIMITS[subscription.plan], ...effectiveLimits(subscription.plan) };
          return {
            ok: false,
            error: `Le plan ${plan.label} autorise ${plan.projects} projet(s). Passez Pro pour continuer.`,
          };
        }
        const prepared = prepareDataset(input, name, researchType, subscription.plan);
        if (!prepared.ok) return prepared;
        const base: Project = {
          id: uid("proj"),
          name,
          discipline,
          researchType,
          description,
          createdAt: nowIso(),
          updatedAt: nowIso(),
          ...prepared.part,
          // Calculé en arrière-plan (Web Worker) juste après la création.
          clean: emptyClean(),
          derived: [],
          appliedEngines: [],
          patches: [],
          imputations: [],
          auditLog: [{ id: uid("log"), timestamp: nowIso(), user: user?.fullName || "Research_User", ...prepared.entry }],
          exportHistory: [],
          outlierMethod: "iqr",
          zThreshold: 3,
          iqrK: 1.5,
          ...(cloudTarget ? { cloudTarget } : {}),
        };
        const project = usesChildNutritionDefaults(researchType) ? applyAutoNutritionEngines(base) : base;
        set({ projects: [project, ...projects] });
        return { ok: true, project, truncated: prepared.truncated };
      },
      fillProject: (id, input) => {
        const { subscription, projects, user } = get();
        const current = projects.find((project) => project.id === id);
        // Jamais par-dessus des données : seulement dans un projet encore vide.
        if (!current || !isEmptyProject(current)) {
          return { ok: false, error: tr("Ce projet contient déjà des données.", "This project already has data.") };
        }
        const researchType = projectResearchType(current.researchType);
        const prepared = prepareDataset(input, current.name, researchType, subscription.plan);
        if (!prepared.ok) return prepared;
        const base: Project = {
          ...current,
          ...prepared.part,
          updatedAt: nowIso(),
          clean: emptyClean(),
          derived: [],
          appliedEngines: [],
          auditLog: [{ id: uid("log"), timestamp: nowIso(), user: user?.fullName || "Research_User", ...prepared.entry }, ...current.auditLog],
        };
        const project = usesChildNutritionDefaults(researchType) ? applyAutoNutritionEngines(base) : base;
        set({ projects: projects.map((item) => (item.id === id ? project : item)) });
        return { ok: true, project, truncated: prepared.truncated };
      },
      updateProject: (id, updater) =>
        set({
          projects: get().projects.map((project) => (project.id === id ? recordAuditChanges(project, updater(project)) : project)),
        }),
      deleteProject: (id) => set({ projects: get().projects.filter((project) => project.id !== id) }),
      recompute: (id) => {
        const project = get().projects.find((item) => item.id === id);
        if (!project) return;
        const rules = ensureIdRequiredRules(project.rules, project.codebook);
        if (rules.length === project.rules.length) return;
        get().updateProject(id, (current) => ({ ...current, rules, updatedAt: nowIso() }));
      },
    }),
    {
      name: APP_PERSIST_KEY,
      // Incrémenter à chaque changement de format persisté (voir lib/store/migrations.ts).
      version: PERSIST_VERSION,
      migrate: (persisted, version) =>
        migratePersistedState(persisted, version) as unknown as AppState,
      skipHydration: true,
      storage: persistStorage,
      // Changement de compte : rien d'enregistré dans le nouvel espace = état neuf, jamais
      // les projets du compte précédent restés en mémoire.
      merge: (persisted, current) => ({
        ...current,
        pipeline: {},
        ...(persisted ? (persisted as Partial<AppState>) : freshAccountState()),
      }),
      // Seules les métadonnées passent en JSON : `raw` (binaire) va dans le magasin
      // `tables` d'IndexedDB, `clean` est recalculé au chargement.
      partialize: (state) => ({
        user: state.user,
        subscription: state.subscription,
        invoices: state.invoices,
        projects: persistedProjects(state.projects),
      }),
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          console.error("DataClira: échec de restauration du workbench", error);
        }
      },
    },
  ),
);

/* ------------------------------------------------------------------------------------
 * Moteur en arrière-plan : `clean` est un état dérivé de (raw, codebook, rules, derived,
 * patches). Dès qu'une de ces entrées change (par identité), un calcul est demandé au
 * worker ; seul le résultat de la dernière demande est appliqué.
 * ---------------------------------------------------------------------------------- */

/**
 * Métadonnées persistées, mémoïsées : tant que `projects` ne change pas, la même
 * référence est renvoyée — le stockage reconnaît alors qu'il n'y a rien à écrire
 * (mises à jour du statut moteur, hydratation…).
 */
let persistedFor: Project[] | null = null;
let persistedValue: Project[] = [];
const persistedMeta = new WeakMap<Project, Project>();

function persistedProjects(projects: Project[]): Project[] {
  if (projects === persistedFor) return persistedValue;
  persistedFor = projects;
  persistedValue = projects.map((project) => {
    const cached = persistedMeta.get(project);
    if (cached) return cached;
    const meta: Partial<Project> = { ...project };
    delete meta.raw;
    delete meta.clean;
    persistedMeta.set(project, meta as Project);
    return meta as Project;
  });
  return persistedValue;
}

type PipelineKey = Pick<Project, "raw" | "codebook" | "rules" | "derived" | "patches" | "transforms"> & { locale: Locale };
const requested = new Map<string, PipelineKey>();
const savedTables = new Map<string, ColumnarTable>();

function sameInputs(a: PipelineKey | undefined, b: PipelineKey) {
  return (
    !!a &&
    a.raw === b.raw &&
    a.codebook === b.codebook &&
    a.rules === b.rules &&
    a.derived === b.derived &&
    a.patches === b.patches &&
    a.transforms === b.transforms &&
    a.locale === b.locale
  );
}

function setPipelineStatus(projectId: string, status: PipelineStatus | null) {
  const next = { ...useAppStore.getState().pipeline };
  if (status) next[projectId] = status;
  else delete next[projectId];
  useAppStore.setState({ pipeline: next });
}

function schedulePipeline(project: Project) {
  const key: PipelineKey = {
    raw: project.raw,
    codebook: project.codebook,
    rules: project.rules,
    derived: project.derived,
    patches: project.patches,
    transforms: project.transforms,
    // Les messages d'anomalie sont rédigés dans la langue choisie : recalcul si elle change.
    locale: getLocale(),
  };
  if (sameInputs(requested.get(project.id), key)) return;
  requested.set(project.id, key);
  setPipelineStatus(project.id, { state: "running" });
  void pipelineScheduler()
    .run(project.id, {
      table: project.raw,
      inputs: {
        codebook: project.codebook,
        rules: project.rules,
        derived: project.derived ?? [],
        patches: project.patches ?? [],
        transforms: project.transforms ?? [],
      },
    })
    .then((outcome) => {
      if (outcome.status === "superseded" || requested.get(project.id) !== key) return;
      if (outcome.status === "error") {
        console.error(`DataClira: calcul impossible pour « ${project.name} »`, outcome.error);
        setPipelineStatus(project.id, { state: "error", error: outcome.error });
        return;
      }
      useAppStore.setState((state) => ({
        projects: state.projects.map((item) =>
          item.id === project.id ? { ...item, clean: outcome.clean } : item,
        ),
        pipeline: { ...state.pipeline, [project.id]: { state: "idle", ms: outcome.ms } },
      }));
    });
}

function syncDerivedState(projects: Project[]) {
  const alive = new Set(projects.map((project) => project.id));
  for (const project of projects) {
    if (!project.raw) continue;
    schedulePipeline(project);
    if (savedTables.get(project.id) !== project.raw) {
      savedTables.set(project.id, project.raw);
      void saveTable(project.id, project.raw).catch((error) =>
        console.error("DataClira: sauvegarde des données brutes impossible", error),
      );
    }
  }
  for (const id of [...requested.keys()]) {
    if (alive.has(id)) continue;
    requested.delete(id);
    pipelineScheduler().forget(id);
    setPipelineStatus(id, null);
  }
  for (const id of [...savedTables.keys()]) {
    if (alive.has(id)) continue;
    savedTables.delete(id);
    void deleteTable(id).catch(() => undefined);
  }
}

let syncInstalled = false;

/**
 * Restaure les tables brutes (et migre l'ancien format `rawRows` JSON), puis active
 * la synchronisation moteur / stockage. Appelé une fois par StoreProvider.
 */
export async function restoreWorkbench() {
  const restored: Project[] = [];
  for (const project of useAppStore.getState().projects) {
    const legacy = (project as Project & { rawRows?: DataRow[] }).rawRows;
    const inMemory = (project.raw as ColumnarTable | undefined) ?? null;
    let raw = inMemory;
    if (Array.isArray(legacy)) {
      raw = tableFromRows(legacy);
    } else if (!raw) {
      raw = await loadTable(project.id).catch(() => null);
      // Relue depuis IndexedDB : déjà sauvegardée.
      if (raw) savedTables.set(project.id, raw);
    }
    // Projet de démonstration : même identifiant dans chaque espace, données régénérées.
    if (!raw && project.id === SAMPLE_PROJECT_ID) raw = createSampleProject().raw;
    if (!raw) console.error(`DataClira: données brutes introuvables pour « ${project.name} »`);
    // `clean` n'est jamais persisté : vide jusqu'au premier calcul du worker.
    const next = {
      ...project,
      raw: raw ?? emptyTable(),
      clean: project.clean ?? emptyClean(),
    } as Project & { rawRows?: DataRow[]; rows?: DataRow[] };
    delete next.rawRows;
    delete next.rows; // ancien format (lignes nettoyées en objets)
    restored.push(next);
  }
  useAppStore.setState({ projects: restored });
  for (const project of restored) useAppStore.getState().recompute(project.id);

  if (!syncInstalled) {
    syncInstalled = true;
    useAppStore.subscribe((current, previous) => {
      if (current.projects !== previous.projects) syncDerivedState(current.projects);
    });
    subscribeLocale(() => syncDerivedState(useAppStore.getState().projects));
  }
  syncDerivedState(useAppStore.getState().projects);
  useAppStore.getState().setHydrated(true);
}

let switching: Promise<void> = Promise.resolve();

/**
 * Projets créés sans être connecté (essai) : ils suivent le compte qui se connecte ensuite
 * sur ce navigateur, puis l'espace invité est vidé. Le projet de démonstration n'est pas repris.
 */
async function adoptGuestProjects(guest: string) {
  const stored = await persistStorage.getItem(guest);
  const projects = (stored?.state as Partial<PersistedState> | undefined)?.projects;
  if (!Array.isArray(projects)) return;
  const current = useAppStore.getState().projects;
  const known = new Set(current.map((project) => project.id));
  const adopted = projects.filter((project) => project && project.id !== SAMPLE_PROJECT_ID && !known.has(project.id));
  if (adopted.length) useAppStore.setState({ projects: [...adopted, ...current] });
  await persistStorage.removeItem(guest);
}

/**
 * Ouvre l'espace local d'un compte (ADR 0028). Les projets du compte précédent restent
 * enregistrés sous sa propre clé ; seuls ceux du compte connecté sont chargés.
 */
export function openWorkspace(userId: string | null): Promise<void> {
  switching = switching.then(async () => {
    const name = workspaceName(userId, isCloudAuthEnabled());
    if (useAppStore.persist.getOptions().name === name && useAppStore.getState().hydrated) return;
    await persistStorage.flush();
    useAppStore.getState().setHydrated(false);
    // Les tables du compte précédent ne sont plus « vivantes » : les oublier sans les effacer.
    for (const id of [...requested.keys()]) pipelineScheduler().forget(id);
    requested.clear();
    savedTables.clear();
    useAppStore.persist.setOptions({ name });
    if (userId && name !== LEGACY_WORKSPACE) {
      await moveWorkspace(LEGACY_WORKSPACE, name, (state) => ownsLegacyWorkspace(state, userId)).catch((error) =>
        console.error("DataClira: reprise des projets locaux impossible", error),
      );
    }
    await useAppStore.persist.rehydrate();
    if (userId && name !== LEGACY_WORKSPACE) await adoptGuestProjects(workspaceName(null, true));
    await restoreWorkbench();
  });
  return switching;
}

/** Projet dont le calcul en arrière-plan n'est pas terminé. */
export function isPipelineBusy(projectId: string) {
  return useAppStore.getState().pipeline[projectId]?.state === "running";
}

/** Attend la fin du calcul en cours (export, rapport) et renvoie le projet à jour. */
export function whenPipelineIdle(projectId: string): Promise<Project | undefined> {
  const pick = () => useAppStore.getState().projects.find((project) => project.id === projectId);
  if (!isPipelineBusy(projectId)) return Promise.resolve(pick());
  return new Promise((resolve) => {
    const unsubscribe = useAppStore.subscribe((state) => {
      if (state.pipeline[projectId]?.state === "running") return;
      unsubscribe();
      resolve(pick());
    });
  });
}

/** Échantillon de lignes brutes pour les assistants (détection de moteurs, mapping). */
export function rawSample(project: Project, size = 2000) {
  return sampleRows(project.raw, size);
}

function ruleUsesVariable(rule: CleaningRule, removed: Set<string>) {
  if (removed.has(rule.targetVar)) return true;
  for (const key of ["variable2", "thenVar", "ifVar", "idVar", "orderVar"] as const) {
    const value = rule.params[key];
    if (typeof value === "string" && removed.has(value)) return true;
  }
  const columns = rule.params.columns;
  if (Array.isArray(columns) && columns.some((column) => removed.has(String(column)))) return true;
  return false;
}

function derivedUsesVariable(item: DerivedVariable, removed: Set<string>) {
  if (removed.has(item.sourceVar)) return true;
  if (item.sourceVar2 && removed.has(item.sourceVar2)) return true;
  if (item.idVar && removed.has(item.idVar)) return true;
  if (item.orderVar && removed.has(item.orderVar)) return true;
  for (const key of [
    "sexVar",
    "ageVar",
    "weightVar",
    "heightVar",
    "muacVar",
    "measureVar",
    "oedemaVar",
  ] as const) {
    const value = item[key];
    if (typeof value === "string" && removed.has(value)) return true;
  }
  if (item.kind === "formula" && item.expression) {
    try {
      if (formulaColumns(parseFormula(item.expression)).some((name) => removed.has(name))) return true;
    } catch {
      // formule illisible : laissée telle quelle (colonne vide dans le pipeline)
    }
  }
  return derivedOutputNames(item).some((name) => removed.has(name));
}

/**
 * Ce qui disparaît avec des variables supprimées : à montrer avant de confirmer.
 * Même logique que `patchCodebook`, sans rien modifier.
 */
export function variableImpact(project: Project, names: string[]) {
  const removed = new Set(names);
  return {
    rules: project.rules.filter((rule) => ruleUsesVariable(rule, removed)).map((rule) => rule.name),
    derived: (project.derived ?? [])
      .filter((item) => derivedUsesVariable(item, removed))
      .map((item) => item.name)
      .filter((name) => !removed.has(name)),
    patches: (project.patches ?? []).filter((patch) => removed.has(patch.matchVar) || removed.has(patch.setVar)).length,
    blocks: (project.report?.blocks ?? []).filter(
      (block) => (block.variable && removed.has(block.variable)) || (block.variable2 && removed.has(block.variable2)),
    ).length,
  };
}

export function patchCodebook(project: Project, codebook: CodebookVariable[]) {
  const kept = new Set(codebook.map((variable) => variable.name));
  const removedNames = project.codebook
    .map((variable) => variable.name)
    .filter((name) => !kept.has(name));
  const removed = new Set(removedNames);

  let raw = project.raw;
  let rules = project.rules;
  let derived = project.derived ?? [];
  let patches = project.patches ?? [];
  let transforms = project.transforms ?? [];
  let report = project.report;

  if (removed.size) {
    // Suppression de colonnes : O(colonnes), aucune donnée recopiée.
    raw = dropColumns(raw, removed);
    rules = rules.filter((rule) => !ruleUsesVariable(rule, removed));
    derived = derived.filter((item) => !derivedUsesVariable(item, removed));
    patches = patches.filter(
      (patch) => !removed.has(patch.matchVar) && !removed.has(patch.setVar),
    );
    transforms = transforms.filter((transform) => !removed.has(transform.variable));
    if (report) {
      report = {
        ...report,
        featuredVars: report.featuredVars.filter((name) => !removed.has(name)),
        groups: report.groups.map((group) => ({
          ...group,
          variables: group.variables.filter((name) => !removed.has(name)),
        })),
        blocks: report.blocks.map((block) => ({
          ...block,
          variable: block.variable && removed.has(block.variable) ? undefined : block.variable,
          variable2: block.variable2 && removed.has(block.variable2) ? undefined : block.variable2,
        })),
      };
    }
  }

  const nextCodebook = codebookForDerived(codebook, derived);
  rules = ensureIdRequiredRules(rules, nextCodebook);
  const nextProject: Project = {
    ...project,
    codebook: nextCodebook,
    raw,
    rules,
    derived,
    patches,
    transforms,
    report,
    dataset: {
      ...project.dataset,
      columnCount: nextCodebook.length,
      rowCount: raw.rowCount,
    },
  };
  const detail = removedNames.length
    ? tr(`${nextCodebook.length} variables · ${removedNames.length} supprimée(s) (${removedNames.slice(0, 4).join(", ")}${removedNames.length > 4 ? "…" : ""})`, `${nextCodebook.length} variables · ${removedNames.length} removed (${removedNames.slice(0, 4).join(", ")}${removedNames.length > 4 ? "…" : ""})`)
    : tr(`${nextCodebook.length} variables documentées`, `${nextCodebook.length} variables documented`);
  return log(nextProject, tr("Mise à jour du codebook", "Codebook update"), detail);
}

/** Ajoute ou retire des transformations de colonnes (conversion d'unités…), tracé dans l'audit. */
export function setTransforms(project: Project, transforms: ColumnTransform[], detail: string) {
  return log({ ...project, transforms }, tr("Transformation de colonne", "Column transform"), detail);
}

export function patchRules(project: Project, rules: CleaningRule[]) {
  return log({ ...project, rules }, tr("Mise à jour du moteur de règles", "Rules engine update"), tr(`${rules.filter((r) => r.active).length} règles actives`, `${rules.filter((r) => r.active).length} active rules`));
}

export function patchPatches(project: Project, patches: CellPatch[]) {
  return log({ ...project, patches }, tr("Corrections ciblées", "Targeted corrections"), tr(`${patches.length} patch(es) ID / recodage`, `${patches.length} ID / recode patch(es)`));
}

/** Correction cellule → patch sur `_id` + re-pipeline + audit avant/après. */
export function correctCellValue(
  project: Project,
  input: { rowId: number; column: string; value: string; note?: string },
) {
  const previousRaw =
    cellById(project.raw, input.rowId, input.column) ??
    cellById(project.clean.table, input.rowId, input.column);
  const previous =
    previousRaw === null || previousRaw === undefined || previousRaw === ""
      ? "(vide)"
      : String(previousRaw);
  const nextLabel = input.value.trim() === "" ? "(vide)" : input.value;
  const patch: CellPatch = {
    id: uid("patch"),
    matchVar: "_id",
    matchValue: String(input.rowId),
    setVar: input.column,
    setValue: input.value,
    note: input.note,
  };
  const patches = [...(project.patches ?? []), patch];
  const detail = [
    `Ligne #${input.rowId}`,
    tr(`variable « ${input.column} »`, `variable “${input.column}”`),
    tr(`« ${previous} » → « ${nextLabel} »`, `“${previous}” → “${nextLabel}”`),
    input.note ? `(${input.note})` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return log({ ...project, patches }, tr("Correction d'anomalie", "Issue correction"), detail);
}

/** Calcule des suggestions de manquants (sans écrire encore dans les données). */
export function runImputation(project: Project) {
  const pending = suggestImputations(project.clean.table, project.codebook);
  const kept = (project.imputations ?? []).filter((item) => item.status !== "pending");
  const imputations = [...kept, ...pending];
  return log(
    { ...project, imputations },
    tr("Estimation des manquants", "Missing value estimation"),
    tr(`${pending.length} suggestion(s) en attente de validation`, `${pending.length} suggestion(s) awaiting review`),
  );
}

export function pendingImputations(project: Project) {
  return (project.imputations ?? []).filter((item) => item.status === "pending");
}

function applyAcceptedImputations(
  project: Project,
  accepted: CellImputation[],
  nextImputations: CellImputation[],
) {
  const patches: CellPatch[] = [
    ...(project.patches ?? []),
    ...accepted.map((item) => ({
      id: uid("patch"),
      matchVar: "_id",
      matchValue: String(item.rowId),
      setVar: item.column,
      setValue: item.value,
      note: tr(`Imputation acceptée (${item.source})`, `Imputation accepted (${item.source})`),
    })),
  ];
  return log(
    { ...project, patches, imputations: nextImputations },
    tr("Acceptation d'imputations", "Imputations accepted"),
    tr(`${accepted.length} valeur(s) estimée(s) acceptée(s)`, `${accepted.length} estimated value(s) accepted`),
  );
}

/** Accepte les suggestions (toutes, une ligne, ou une sélection de lignes). */
export function acceptImputations(
  project: Project,
  scope: { all?: boolean; rowIds?: number[]; ids?: string[] },
) {
  const current = project.imputations ?? [];
  const selected = new Set(scope.ids ?? []);
  const rows = new Set(scope.rowIds ?? []);
  const accepted = current.filter((item) => {
    if (item.status !== "pending") return false;
    if (scope.all) return true;
    if (selected.size && selected.has(item.id)) return true;
    if (rows.size && rows.has(item.rowId)) return true;
    return false;
  });
  if (!accepted.length) return project;
  const acceptedIds = new Set(accepted.map((item) => item.id));
  const nextImputations = current.map((item) =>
    acceptedIds.has(item.id) ? { ...item, status: "accepted" as const } : item,
  );
  return applyAcceptedImputations(project, accepted, nextImputations);
}

/** Refuse les suggestions (toutes, une ligne, ou une sélection). */
export function rejectImputations(
  project: Project,
  scope: { all?: boolean; rowIds?: number[]; ids?: string[] },
) {
  const current = project.imputations ?? [];
  const selected = new Set(scope.ids ?? []);
  const rows = new Set(scope.rowIds ?? []);
  let count = 0;
  const imputations = current.map((item) => {
    if (item.status !== "pending") return item;
    const hit =
      scope.all ||
      (selected.size > 0 && selected.has(item.id)) ||
      (rows.size > 0 && rows.has(item.rowId));
    if (!hit) return item;
    count += 1;
    return { ...item, status: "rejected" as const };
  });
  if (!count) return project;
  return log(
    { ...project, imputations },
    tr("Refus d'imputations", "Imputations rejected"),
    tr(`${count} suggestion(s) refusée(s)`, `${count} suggestion(s) rejected`),
  );
}

export function anomalyCountsByVariable(project: Project) {
  const counts = new Map<string, number>();
  const columns = project.codebook.map((variable) => variable.name);
  const { clean } = project;
  for (let index = 0; index < clean.table.rowCount; index += 1) {
    // Seules les lignes avec anomalie peuvent compter (même règle que la Matrice).
    if (!hasAnomaly(clean, index)) continue;
    for (const column of columns) {
      if (isAlertAt(clean, index, column)) counts.set(column, (counts.get(column) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([column, count]) => ({ column, count }))
    .sort((a, b) => b.count - a.count);
}

const RECOMMENDED_ACTION: Record<CleaningRule["kind"], CleaningRule["action"]> = {
  required: "flag",
  sentinel: "recode_missing",
  range: "recode_missing",
  outlier_iqr: "recode_missing",
  outlier_z: "recode_missing",
  consent: "drop",
  equals: "flag",
  duplicate: "dedupe",
  repeat_diff: "flag",
  panel_delta: "flag",
  logic_if: "flag",
  who_flag: "recode_missing",
  cross_compare: "flag",
  diff_range: "flag",
  date_order: "flag",
  date_window: "flag",
  skip_logic: "flag",
  digit_heaping: "flag",
  below_lod: "recode_missing",
};

export function setRuleAction(project: Project, id: string, action: CleaningRule["action"]) {
  return patchRules(
    project,
    project.rules.map((rule) => (rule.id === id ? { ...rule, action, active: true } : rule)),
  );
}

export function applyRecommendedTreatments(project: Project) {
  const rules = project.rules.map((rule) => ({
    ...rule,
    active: true,
    action: RECOMMENDED_ACTION[rule.kind] ?? rule.action,
  }));
  return log(
    { ...project, rules },
    tr("Traitement des incohérences", "Inconsistency treatment"),
    tr("Sentinelles → NA, hors plage → NA, outliers → NA, consentement 0 exclu, doublons supprimés", "Sentinels → NA, out of range → NA, outliers → NA, consent 0 excluded, duplicates removed"),
  );
}

export function scanOutliers(project: Project) {
  const exists = project.rules.some((rule) => rule.kind === "outlier_iqr" || rule.kind === "outlier_z");
  const numeric = project.codebook.filter((variable) => variable.type === "numeric");
  const extra: CleaningRule[] = exists
    ? []
    : numeric.map((variable) => ({
        id: uid("RULE"),
        name: `Outliers ${project.outlierMethod.toUpperCase()} — ${variable.name}`,
        kind: project.outlierMethod === "iqr" ? "outlier_iqr" : "outlier_z",
        targetVar: variable.name,
        action: "flag" as const,
        params: { k: project.iqrK, z: project.zThreshold },
        active: true,
      }));
  const rules = extra.length ? [...project.rules, ...extra] : project.rules;
  return log(
    { ...project, rules },
    tr(`Scanner outliers (${project.outlierMethod.toUpperCase()})`, `Outlier scan (${project.outlierMethod.toUpperCase()})`),
    tr(`${numeric.length} variables numériques analysées`, `${numeric.length} numeric variables analysed`),
  );
}

export function patchDerived(project: Project, derived: DerivedVariable[]) {
  const previousNames = new Set((project.derived ?? []).flatMap(derivedOutputNames));
  const originalCodebook = project.codebook.filter((variable) => !previousNames.has(variable.name));
  const codebook = codebookForDerived(originalCodebook, derived);
  return log(
    { ...project, codebook, derived },
    tr("Variables de suivi", "Follow-up variables"),
    tr(`${derived.length} variable(s) calculée(s) (lag, g/kg/jour, admission, sortie, z-scores OMS, tranches)`, `${derived.length} computed variable(s) (lag, g/kg/day, admission, discharge, WHO z-scores, classes)`),
  );
}

/**
 * Fusionne une autre base dans les données brutes (`merge m:1 cle using autre`).
 * Les nouvelles colonnes sont décrites dans le dictionnaire (inférence) et reçoivent
 * leurs contrôles par défaut ; la fusion est tracée dans `joins` et l'historique.
 */
export function mergeDataset(project: Project, other: ColumnarTable, source: string, options: JoinOptions) {
  const { table, preview } = joinTables(project.raw, other, options);
  const derivedNames = new Set((project.derived ?? []).flatMap(derivedOutputNames));
  const childDefaults = usesChildNutritionDefaults(projectResearchType(project.researchType));
  const addedTable = { ...table, names: preview.added };
  const addedVars = preview.added.length ? inferCodebookFromTable(addedTable, { childRanges: childDefaults }) : [];
  const base = project.codebook.filter((variable) => !derivedNames.has(variable.name));
  const codebook = codebookForDerived([...base, ...addedVars], project.derived ?? []);
  const ruleIds = new Set(project.rules.map((rule) => rule.id));
  const extraRules = defaultRulesFromCodebook(addedVars).filter((rule) => !ruleIds.has(rule.id));
  const rules = ensureIdRequiredRules([...project.rules, ...extraRules], codebook);
  const record: JoinRecord = {
    id: uid("join"),
    createdAt: nowIso(),
    source,
    leftKey: options.leftKey,
    rightKey: options.rightKey,
    how: options.how,
    conflict: options.conflict,
    added: preview.added,
    updated: options.conflict === "suffix" ? [] : preview.conflicts,
    rowsBefore: preview.rowsBefore,
    rowsAfter: preview.rowsAfter,
    matchedRows: preview.matchedRows,
    unusedKeys: preview.unusedKeys,
    duplicateKeys: preview.duplicateKeys.length,
  };
  const next: Project = {
    ...project,
    raw: table,
    codebook,
    rules,
    joins: [...(project.joins ?? []), record],
    dataset: { ...project.dataset, rowCount: table.rowCount, columnCount: codebook.length },
  };
  const dropped = preview.rowsBefore - preview.rowsAfter;
  return {
    project: log(
      next,
      tr("Fusion de bases", "Dataset merge"),
      tr(
        `${source} par ${options.leftKey} = ${options.rightKey} : ${preview.matchedRows}/${preview.rowsBefore} ligne(s) retrouvée(s), ${preview.added.length} colonne(s) ajoutée(s)${record.updated.length ? `, ${record.updated.length} mise(s) à jour` : ""}${dropped ? `, ${dropped} ligne(s) sans correspondance retirée(s)` : ""}`,
        `${source} on ${options.leftKey} = ${options.rightKey}: ${preview.matchedRows}/${preview.rowsBefore} row(s) matched, ${preview.added.length} column(s) added${record.updated.length ? `, ${record.updated.length} updated` : ""}${dropped ? `, ${dropped} unmatched row(s) removed` : ""}`,
      ),
    ),
    preview,
  };
}

/**
 * Réunit des colonnes en une nouvelle (première valeur remplie, dans l'ordre donné).
 * Avec `removeSources`, les colonnes d'origine sont ensuite supprimées comme depuis
 * le dictionnaire (règles, calculs et corrections qui les utilisaient retirés).
 */
export function combineProjectColumns(project: Project, sources: string[], name: string, removeSources: boolean) {
  const target = name.trim();
  if (!target) throw new Error(tr("Donnez un nom à la nouvelle colonne.", "Give the new column a name."));
  if (project.codebook.some((variable) => variable.name === target) || project.raw.names.includes(target)) {
    throw new Error(tr(`Une colonne « ${target} » existe déjà.`, `A column “${target}” already exists.`));
  }
  if (sources.length < 2) throw new Error(tr("Choisissez au moins deux colonnes.", "Choose at least two columns."));
  const stats = combinePreview(project.raw, sources);
  const raw = combineColumns(project.raw, sources, target);
  const childDefaults = usesChildNutritionDefaults(projectResearchType(project.researchType));
  const [inferred] = inferCodebookFromTable({ ...raw, names: [target] }, { childRanges: childDefaults });
  const sourceLabel = project.codebook.find((variable) => variable.name === sources[0])?.label;
  const added = {
    ...inferred,
    label: sourceLabel && sourceLabel !== sources[0] ? sourceLabel : tr(`Réunion de ${sources.join(", ")}`, `Combined from ${sources.join(", ")}`),
  };
  // La nouvelle colonne se place juste après la première colonne d'origine.
  const codebook = [...project.codebook];
  const at = codebook.findIndex((variable) => variable.name === sources[0]);
  codebook.splice(at < 0 ? codebook.length : at + 1, 0, added);
  let next = log(
    {
      ...project,
      raw,
      codebook,
      dataset: { ...project.dataset, columnCount: codebook.length },
    },
    tr("Réunion de colonnes", "Columns combined"),
    tr(
      `${sources.join(" + ")} → ${target} : ${stats.filled} ligne(s) remplie(s), ${stats.conflicts} avec des valeurs différentes (première colonne gardée)`,
      `${sources.join(" + ")} → ${target}: ${stats.filled} filled row(s), ${stats.conflicts} with different values (first column kept)`,
    ),
  );
  if (removeSources) {
    const removed = new Set(sources);
    next = patchCodebook(next, next.codebook.filter((variable) => !removed.has(variable.name)));
  }
  return { project: next, stats };
}

export function patchColumnMap(project: Project, pairs: ColumnRename[]) {
  const { project: renamed, applied, skipped } = applyColumnMapping(project, pairs);
  if (applied === 0) return { project, applied, skipped };
  const skipNote = skipped.length ? tr(` · ${skipped.length} ignorée(s)`, ` · ${skipped.length} skipped`) : "";
  return {
    project: log(
      renamed,
      tr("Mapping de colonnes", "Column mapping"),
      tr(`${applied} colonne(s) renommée(s)${skipNote}`, `${applied} column(s) renamed${skipNote}`),
    ),
    applied,
    skipped,
  };
}

function ruleSignature(rule: CleaningRule) {
  return `${rule.kind}|${rule.targetVar}|${rule.action}|${JSON.stringify(rule.params)}`;
}

export function applyRuleEngine(
  project: Project,
  engineId: RuleEngineId,
  ctx: { idVar: string; orderVar: string },
  mapping?: EngineMapping,
) {
  const preset = buildEngine(engineId, project.codebook, ctx, sampleRows(project.raw), mapping);
  const meta = engineById(engineId);
  const existingRuleNames = new Set(project.rules.map((rule) => rule.name));
  const existingDerived = new Set((project.derived ?? []).map((item) => item.name));
  // Même contrôle déjà présent (ex. plage du PB issue du dictionnaire) : pas de doublon.
  const existingChecks = new Set(project.rules.map(ruleSignature));
  const addedRules = preset.rules.filter(
    (rule) => !existingRuleNames.has(rule.name) && !existingChecks.has(ruleSignature(rule)),
  );
  const addedDerived = preset.derived.filter((item) => !existingDerived.has(item.name));
  const rules = [...addedRules, ...project.rules];
  const derived = [...(project.derived ?? []), ...addedDerived];
  const codebook = codebookForDerived(project.codebook, derived);
  const appliedEngines = [engineId, ...(project.appliedEngines ?? []).filter((id) => id !== engineId)];
  return log(
    { ...project, codebook, rules, derived, appliedEngines },
    tr(`Moteur ${meta?.name ?? engineId}`, `Engine ${meta?.name ?? engineId}`),
    tr(`${addedRules.length} règle(s) et ${addedDerived.length} variable(s) ajoutées`, `${addedRules.length} rule(s) and ${addedDerived.length} variable(s) added`),
  );
}

/**
 * Change le type de recherche : seuls les moteurs recommandés du catalogue changent.
 * Le dictionnaire et les règles déjà en place ne sont pas touchés.
 */
export function setResearchType(project: Project, researchType: ResearchType): Project {
  return log({ ...project, researchType }, tr("Type de recherche modifié", "Type of research changed"), researchTypeMeta(researchType).label);
}

export interface ProjectDetails {
  name: string;
  researchType: ResearchType;
  discipline: string;
  description: string;
}

/**
 * Modifie le nom, le type de recherche, la discipline et l'objectif du projet.
 * Chaque changement est tracé dans l'audit. Données, dictionnaire et règles ne bougent pas.
 */
export function editProjectDetails(project: Project, details: ProjectDetails): Project {
  const name = details.name.trim() || project.name;
  const discipline = details.discipline.trim();
  const description = details.description.trim();
  const currentType = projectResearchType(project.researchType);
  let next: Project = project;
  if (name !== project.name) {
    next = log({ ...next, name }, tr("Projet renommé", "Project renamed"), `${project.name} → ${name}`);
  }
  if (details.researchType !== currentType) {
    next = setResearchType(next, details.researchType);
  }
  if (discipline !== project.discipline || description !== project.description) {
    next = log({ ...next, discipline, description }, tr("Fiche du projet modifiée", "Project details changed"), discipline);
  }
  return next;
}

/**
 * Annule une entrée du journal : ses modifications reprennent leur valeur d'avant, les
 * modifications faites depuis sont gardées. L'annulation est elle-même tracée (et peut
 * donc être annulée à son tour).
 */
export function undoAuditEntry(project: Project, entryId: string): Project | null {
  const changeSet = changeSetFor(project, entryId);
  const entry = project.auditLog.find((item) => item.id === entryId);
  if (!changeSet || !entry || !checkUndo(project, changeSet).ok) return null;
  const reverted = log(
    revertChangeSet(project, changeSet),
    tr("Modification annulée", "Change undone"),
    `${entry.action}${entry.details ? ` — ${entry.details}` : ""}`,
  );
  const undoId = reverted.auditLog[0].id;
  return {
    ...reverted,
    auditChanges: (project.auditChanges ?? []).map((set) => (set === changeSet ? { ...set, undoneBy: undoId } : set)),
  };
}

/** Moteurs appliqués d'office quand les colonnes s'y prêtent (focus malnutrition 6–59 mois). */
export const AUTO_NUTRITION_ENGINES: RuleEngineId[] = ["who_zscore", "program_outcomes"];

/**
 * À l'import : z-scores OMS 2006 (si sexe + âge + une mesure) et contrôles CMAM
 * (plage du PB, statut MAS / MAM) dès qu'une mesure anthropométrique est reconnue.
 * Les autres moteurs restent au catalogue, à la demande.
 */
export function applyAutoNutritionEngines(project: Project): Project {
  const hasAnthro = project.codebook.some((variable) => variable.role === "Anthropometry");
  if (!hasAnthro) return project;
  let next = project;
  for (const engineId of AUTO_NUTRITION_ENGINES) {
    const preview = buildEngine(engineId, next.codebook, { idVar: "", orderVar: "" }, sampleRows(next.raw));
    if (!preview.rules.length && !preview.derived.length) continue;
    next = applyRuleEngine(next, engineId, { idVar: "", orderVar: "" });
  }
  if (next === project) return project;
  return log(
    next,
    tr("Moteurs nutrition appliqués automatiquement", "Nutrition engines applied automatically"),
    tr("Mesures anthropométriques reconnues : z-scores OMS 2006 et statut MAS / MAM (OMS, CMAM) préparés.", "Anthropometric measurements recognised: WHO 2006 z-scores and SAM / MAM status (WHO, CMAM) prepared."),
  );
}

export function applyNutritionPresets(project: Project, idVar: string, orderVar: string) {
  return applyRuleEngine(project, "nutrition", { idVar, orderVar });
}

/** État du calcul en arrière-plan d'un projet, pour l'interface. */
export function usePipelineStatus(projectId: string): PipelineStatus | undefined {
  return useAppStore((state) => state.pipeline[projectId]);
}
