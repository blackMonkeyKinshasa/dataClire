import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import { migratePersistedState, PERSIST_VERSION } from "@/lib/store/migrations";

/** État tel qu'enregistré avant le versionnage (version 0) : champs manquants, ancien format. */
function legacyState() {
  return {
    user: null,
    subscription: { plan: "free", interval: "monthly", status: "active", currentPeriodEnd: "", seats: 1 },
    projects: [
      {
        id: "proj_old",
        name: "Enquête 2025",
        discipline: "Santé",
        description: "",
        createdAt: "2025-03-01T00:00:00.000Z",
        updatedAt: "2025-03-02T00:00:00.000Z",
        dataset: { id: "ds", name: "wave1", source: "csv", rowCount: 2, columnCount: 2 },
        rawRows: [{ _id: 1, _anomalies: [], _flags: [], age: 3 }],
        rows: [{ _id: 1 }],
        codebook: [{ name: "age", type: "numeric", role: "Demographic" }],
        rules: [
          { id: "r1", name: "Âge", kind: "range", targetVar: "age", action: "flag", params: { min: 0, max: 120 } },
          { kind: "sentinel", targetVar: "age" },
          "règle corrompue",
        ],
        auditLog: [],
      },
      { name: "sans identifiant" },
      null,
    ],
  };
}

describe("migrations du stockage local", () => {
  it("v2 → v3 : refait les libellés automatiques mal capitalisés, garde ceux saisis à la main", () => {
    const v2 = {
      projects: [
        {
          id: "p",
          codebook: [
            { name: "informations_générales_catégorie", label: "Informations GéNéRales CatéGorie" },
            { name: "œdèmes", label: "œDèMes" },
            { name: "poids_kg", label: "Poids de l'enfant" },
          ],
        },
      ],
    };
    const [project] = migratePersistedState(v2, 2).projects as Array<{ codebook: Array<{ label: string }> }>;
    assert.deepEqual(
      project.codebook.map((variable) => variable.label),
      ["Informations Générales Catégorie", "Œdèmes", "Poids de l'enfant"],
    );
  });

  it("v0 → v1 : complète les projets, retire les anciens champs, écarte les entrées invalides", () => {
    const state = migratePersistedState(legacyState(), 0);
    const projects = state.projects as Array<Record<string, unknown>>;
    assert.equal(projects.length, 1);
    const [project] = projects;
    assert.equal(project.id, "proj_old");
    assert.equal(project.rows, undefined);
    assert.ok(Array.isArray(project.rawRows), "rawRows conservé pour restoreWorkbench");
    for (const key of ["derived", "appliedEngines", "patches", "imputations", "exportHistory"]) {
      assert.deepEqual(project[key], [], key);
    }
    assert.equal(project.outlierMethod, "iqr");
    assert.equal(project.zThreshold, 3);
    assert.equal(project.iqrK, 1.5);

    const codebook = project.codebook as Array<Record<string, unknown>>;
    assert.deepEqual(codebook[0].missingValues, []);
    assert.equal(codebook[0].label, "age");

    const rules = project.rules as Array<Record<string, unknown>>;
    assert.equal(rules.length, 2);
    assert.equal(rules[0].active, true);
    assert.deepEqual(rules[1].params, {});
    assert.equal(rules[1].action, "flag");
    assert.equal(typeof rules[1].id, "string");
    assert.deepEqual(state.invoices, []);
  });

  it("v1 → v2 : type de recherche déduit de la discipline ou des moteurs appliqués", () => {
    const v1 = {
      projects: [
        { id: "a", discipline: "Nutrition infantile", appliedEngines: [] },
        { id: "b", discipline: "", appliedEngines: ["who_zscore"] },
        { id: "c", discipline: "Santé", appliedEngines: ["vitals"] },
        { id: "d", discipline: "Santé", researchType: "clinique" },
      ],
    };
    const projects = migratePersistedState(v1, 1).projects as Array<Record<string, unknown>>;
    assert.deepEqual(
      projects.map((project) => project.researchType),
      ["nutrition", "nutrition", "autre", "clinique"],
    );
    // Depuis v0 aussi : « Santé » sans moteur nutrition → autre.
    const fromV0 = migratePersistedState(legacyState(), 0).projects as Array<Record<string, unknown>>;
    assert.equal(fromV0[0].researchType, "autre");
  });

  it("idempotente : un état déjà à jour n'est pas modifié", () => {
    const once = migratePersistedState(legacyState(), 0);
    const twice = migratePersistedState(once, PERSIST_VERSION);
    assert.deepEqual(twice, once);
  });

  it("un état d'une version future est conservé tel quel", () => {
    const future = { projects: [{ id: "p", champInconnu: true }] };
    const original = console.warn;
    console.warn = () => {};
    try {
      assert.deepEqual(migratePersistedState(future, PERSIST_VERSION + 1), future);
    } finally {
      console.warn = original;
    }
  });

  it("entrée illisible : état vide, sans exception", () => {
    assert.deepEqual(migratePersistedState("corrompu", 0), { projects: [], invoices: [] });
  });

  it("Zustand persist : un état v0 est restauré (et non ignoré) puis réécrit en v1", async () => {
    const memory = new Map<string, string>();
    memory.set("dataclira-test", JSON.stringify({ state: legacyState(), version: 0 }));
    const storage: StateStorage = {
      getItem: (name) => memory.get(name) ?? null,
      setItem: (name, value) => void memory.set(name, value),
      removeItem: (name) => void memory.delete(name),
    };
    type TestState = { projects: Array<{ id: string }>; touch: () => void };
    const store = createStore<TestState>()(
      persist(
        (set) => ({ projects: [], touch: () => set((state) => ({ projects: [...state.projects] })) }),
        {
          name: "dataclira-test",
          version: PERSIST_VERSION,
          migrate: (persisted, version) => migratePersistedState(persisted, version) as unknown as TestState,
          storage: createJSONStorage(() => storage),
          skipHydration: true,
        },
      ),
    );
    await store.persist.rehydrate();
    assert.deepEqual(
      store.getState().projects.map((project) => project.id),
      ["proj_old"],
    );
    store.getState().touch();
    const saved = JSON.parse(memory.get("dataclira-test") ?? "{}");
    assert.equal(saved.version, PERSIST_VERSION);
  });
});
