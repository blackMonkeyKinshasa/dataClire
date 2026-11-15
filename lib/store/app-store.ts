"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { APP_PERSIST_KEY } from "@/lib/brand";
import { applyColumnMapping, type ColumnRename } from "@/lib/engine/column-map";
import { inferCodebook } from "@/lib/engine/infer";
import { buildEngine, engineById, type EngineMapping } from "@/lib/engine/engines";
import { codebookForDerived, derivedOutputNames } from "@/lib/engine/panel";
import {
  applyPipeline,
  defaultRulesFromCodebook,
  ensureIdRequiredRules,
} from "@/lib/engine/wrangle";
import { PLAN_LIMITS, isOverProjectLimit, isOverRowLimit } from "@/lib/plans";
import { createSampleProject } from "@/lib/sample-data";
import { createIdbStorage } from "@/lib/store/idb-storage";
import { nowIso, uid } from "@/lib/utils";
import type {
  CleaningRule,
  CodebookVariable,
  DataRow,
  CellPatch,
  DataSource,
  DerivedVariable,
  Invoice,
  PlanId,
  Project,
  RuleEngineId,
  Subscription,
  UserProfile,
} from "@/types";

interface AppState {
  user: UserProfile | null;
  subscription: Subscription;
  invoices: Invoice[];
  projects: Project[];
  hydrated: boolean;
  setHydrated: (value: boolean) => void;
  signIn: (profile: Partial<UserProfile> & { email: string }) => void;
  signOut: () => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  deleteAccount: () => void;
  changePlan: (plan: PlanId, interval?: Subscription["interval"]) => string | null;
  createProject: (input: {
    name: string;
    discipline: string;
    description: string;
    rows: DataRow[];
    source: DataSource;
    filename?: string;
    truncateToLimit?: boolean;
  }) =>
    | { ok: true; project: Project; truncated?: boolean }
    | { ok: false; error: string; canTruncate?: boolean; maxRows?: number; rowCount?: number };
  updateProject: (id: string, updater: (project: Project) => Project) => void;
  deleteProject: (id: string) => void;
  recompute: (id: string) => void;
}

const defaultSubscription: Subscription = {
  plan: "free",
  interval: "monthly",
  status: "active",
  currentPeriodEnd: "2026-11-21T10:00:00.000Z",
  seats: 1,
};

function runPipeline(
  project: Project,
  patch: Partial<Pick<Project, "codebook" | "rules" | "derived" | "patches">> = {},
) {
  return applyPipeline(
    project.rawRows,
    patch.codebook ?? project.codebook,
    patch.rules ?? project.rules,
    patch.derived ?? project.derived ?? [],
    patch.patches ?? project.patches ?? [],
  );
}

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

export const useAppStore = create<AppState>()(
  persist(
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
      setHydrated: (value) => set({ hydrated: value }),
      signIn: (profile) =>
        set({
          user: {
            id: profile.id || uid("usr"),
            email: profile.email,
            fullName: profile.fullName || profile.email.split("@")[0],
            institution: profile.institution || "Laboratoire indépendant",
            country: profile.country || "France",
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
      deleteAccount: () =>
        set({
          user: null,
          projects: [],
          subscription: defaultSubscription,
          invoices: [],
        }),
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
      createProject: ({ name, discipline, description, rows, source, filename, truncateToLimit }) => {
        const { subscription, projects } = get();
        if (isOverProjectLimit(subscription.plan, projects.length)) {
          return {
            ok: false,
            error: `Le plan ${PLAN_LIMITS[subscription.plan].label} autorise ${PLAN_LIMITS[subscription.plan].projects} projet(s). Passez Pro pour continuer.`,
          };
        }
        const maxRows = PLAN_LIMITS[subscription.plan].rows;
        let working = rows;
        let truncated = false;
        if (isOverRowLimit(subscription.plan, rows.length)) {
          if (!truncateToLimit) {
            return {
              ok: false,
              error: `Ce fichier (${rows.length.toLocaleString("fr-FR")} lignes) dépasse la limite de ${maxRows.toLocaleString("fr-FR")} du plan ${PLAN_LIMITS[subscription.plan].label}.`,
              canTruncate: true,
              maxRows,
              rowCount: rows.length,
            };
          }
          working = rows.slice(0, maxRows).map((row, index) => ({ ...row, _id: index + 1 }));
          truncated = true;
        }
        const codebook = inferCodebook(working);
        const rules = defaultRulesFromCodebook(codebook);
        const cleaned = applyPipeline(working, codebook, rules, [], []);
        const truncateNote = truncated
          ? ` Import tronqué à ${maxRows.toLocaleString("fr-FR")} lignes (limite plan).`
          : "";
        const project: Project = {
          id: uid("proj"),
          name,
          discipline,
          description,
          createdAt: nowIso(),
          updatedAt: nowIso(),
          dataset: {
            id: uid("ds"),
            name: (filename || name).replace(/\.[^.]+$/, ""),
            source,
            originalFilename: filename,
            rowCount: working.length,
            columnCount: codebook.length,
          },
          rawRows: working,
          rows: cleaned,
          codebook,
          rules,
          derived: [],
          appliedEngines: [],
          patches: [],
          auditLog: [
            {
              id: uid("log"),
              timestamp: nowIso(),
              user: get().user?.fullName || "Research_User",
              action: "Importation du jeu de données",
              details: `${working.length} lignes, ${codebook.length} variables, source ${source}.${truncateNote}`,
            },
          ],
          exportHistory: [],
          outlierMethod: "iqr",
          zThreshold: 3,
          iqrK: 1.5,
        };
        set({ projects: [project, ...projects] });
        return { ok: true, project, truncated };
      },
      updateProject: (id, updater) =>
        set({
          projects: get().projects.map((project) => (project.id === id ? updater(project) : project)),
        }),
      deleteProject: (id) => set({ projects: get().projects.filter((project) => project.id !== id) }),
      recompute: (id) => {
        const project = get().projects.find((item) => item.id === id);
        if (!project) return;
        const rules = ensureIdRequiredRules(project.rules, project.codebook);
        const rows = runPipeline(project, { rules });
        get().updateProject(id, (current) => ({
          ...current,
          rules,
          rows,
          updatedAt: nowIso(),
        }));
      },
    }),
    {
      name: APP_PERSIST_KEY,
      skipHydration: true,
      storage: createJSONStorage(() => createIdbStorage()),
      partialize: (state) => ({
        user: state.user,
        subscription: state.subscription,
        invoices: state.invoices,
        projects: state.projects,
      }),
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          console.error("DataClira: échec de restauration du workbench", error);
        }
        state?.setHydrated(true);
      },
    },
  ),
);

export function patchCodebook(project: Project, codebook: CodebookVariable[]) {
  const rules = ensureIdRequiredRules(project.rules, codebook);
  const rows = runPipeline(project, { codebook, rules });
  return log(
    { ...project, codebook, rules, rows },
    "Mise à jour du codebook",
    `${codebook.length} variables documentées`,
  );
}

export function patchRules(project: Project, rules: CleaningRule[]) {
  const rows = runPipeline(project, { rules });
  return log({ ...project, rules, rows }, "Mise à jour du moteur de règles", `${rules.filter((r) => r.active).length} règles actives`);
}

export function patchPatches(project: Project, patches: CellPatch[]) {
  const rows = runPipeline(project, { patches });
  return log({ ...project, patches, rows }, "Corrections ciblées", `${patches.length} patch(es) ID / recodage`);
}

/** Correction cellule → patch sur `_id` + re-pipeline + audit avant/après. */
export function correctCellValue(
  project: Project,
  input: { rowId: number; column: string; value: string; note?: string },
) {
  const source =
    project.rawRows.find((row) => row._id === input.rowId) ??
    project.rows.find((row) => row._id === input.rowId);
  const previousRaw = source ? source[input.column] : undefined;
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
  const rows = runPipeline(project, { patches });
  const detail = [
    `Ligne #${input.rowId}`,
    `variable « ${input.column} »`,
    `« ${previous} » → « ${nextLabel} »`,
    input.note ? `(${input.note})` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return log({ ...project, patches, rows }, "Correction d'anomalie", detail);
}

export function anomalyCountsByVariable(project: Project) {
  const counts = new Map<string, number>();
  for (const row of project.rows) {
    for (const column of project.codebook.map((variable) => variable.name)) {
      const hit =
        row._anomalies.some((item) => item.includes(column)) ||
        row._flags.some((flag) => flag.endsWith(`:${column}`) && row._anomalies.length > 0);
      if (hit) counts.set(column, (counts.get(column) ?? 0) + 1);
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
  const rows = runPipeline(project, { rules });
  return log(
    { ...project, rules, rows },
    "Traitement des incohérences",
    "Sentinelles → NA, hors plage → NA, outliers → NA, consentement 0 exclu, doublons supprimés",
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
  const rows = runPipeline(project, { rules });
  return log(
    { ...project, rules, rows },
    `Scanner outliers (${project.outlierMethod.toUpperCase()})`,
    `${numeric.length} variables numériques analysées`,
  );
}

export function patchDerived(project: Project, derived: DerivedVariable[]) {
  const previousNames = new Set((project.derived ?? []).flatMap(derivedOutputNames));
  const originalCodebook = project.codebook.filter((variable) => !previousNames.has(variable.name));
  const codebook = codebookForDerived(originalCodebook, derived);
  const rows = runPipeline(project, { codebook, derived });
  return log(
    { ...project, codebook, derived, rows },
    "Variables de suivi",
    `${derived.length} variable(s) calculée(s) (lag, g/kg/jour, admission, sortie, z-scores OMS, tranches)`,
  );
}

export function patchColumnMap(project: Project, pairs: ColumnRename[]) {
  const { project: renamed, applied, skipped } = applyColumnMapping(project, pairs);
  if (applied === 0) return { project, applied, skipped };
  const rows = runPipeline(renamed, {
    codebook: renamed.codebook,
    rules: renamed.rules,
    derived: renamed.derived,
    patches: renamed.patches,
  });
  const skipNote = skipped.length ? ` · ${skipped.length} ignorée(s)` : "";
  return {
    project: log(
      { ...renamed, rows },
      "Mapping de colonnes",
      `${applied} colonne(s) renommée(s)${skipNote}`,
    ),
    applied,
    skipped,
  };
}

export function applyRuleEngine(
  project: Project,
  engineId: RuleEngineId,
  ctx: { idVar: string; orderVar: string },
  mapping?: EngineMapping,
) {
  const preset = buildEngine(engineId, project.codebook, ctx, project.rawRows, mapping);
  const meta = engineById(engineId);
  const existingRuleNames = new Set(project.rules.map((rule) => rule.name));
  const existingDerived = new Set((project.derived ?? []).map((item) => item.name));
  const addedRules = preset.rules.filter((rule) => !existingRuleNames.has(rule.name));
  const addedDerived = preset.derived.filter((item) => !existingDerived.has(item.name));
  const rules = [...addedRules, ...project.rules];
  const derived = [...(project.derived ?? []), ...addedDerived];
  const codebook = codebookForDerived(project.codebook, derived);
  const rows = runPipeline(project, { codebook, rules, derived });
  const appliedEngines = [engineId, ...(project.appliedEngines ?? []).filter((id) => id !== engineId)];
  return log(
    { ...project, codebook, rules, derived, rows, appliedEngines },
    `Moteur ${meta?.name ?? engineId}`,
    `${addedRules.length} règle(s) et ${addedDerived.length} variable(s) ajoutées`,
  );
}

export function applyNutritionPresets(project: Project, idVar: string, orderVar: string) {
  return applyRuleEngine(project, "nutrition", { idVar, orderVar });
}
