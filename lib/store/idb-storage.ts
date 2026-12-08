import type { PersistStorage, StorageValue } from "zustand/middleware";
import { LEGACY_PERSIST_KEY, PERSIST_DB_NAME } from "@/lib/brand";
import { isColumnarTable, type ColumnarTable } from "@/lib/engine/table";

const DB_NAME = PERSIST_DB_NAME;
const STORE_NAME = "kv";
/** Tables colonnaires par projet (clonage structuré natif : tableaux typés, pas de JSON). */
const TABLE_STORE = "tables";
const DB_VERSION = 2;
/** Regroupe les rafales de mises à jour (saisie, recompute de tous les projets…). */
const WRITE_DEBOUNCE_MS = 400;

let dbPromise: Promise<IDBDatabase> | null = null;

/** Connexion unique réutilisée (au lieu d'ouvrir / fermer la base à chaque écriture). */
function getDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(TABLE_STORE)) {
        db.createObjectStore(TABLE_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Une autre version de l'app (onglet) demande une mise à niveau : libérer la connexion.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("IndexedDB indisponible"));
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

function idbGet(db: IDBDatabase, name: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(name);
    request.onsuccess = () => {
      const value = request.result;
      resolve(typeof value === "string" ? value : value == null ? null : String(value));
    };
    request.onerror = () => reject(request.error ?? new Error("Lecture IndexedDB impossible"));
  });
}

function idbSet(db: IDBDatabase, name: string, value: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Écriture IndexedDB impossible"));
    tx.objectStore(STORE_NAME).put(value, name);
  });
}

function idbRemove(db: IDBDatabase, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Suppression IndexedDB impossible"));
    tx.objectStore(STORE_NAME).delete(name);
  });
}

function readLocalLegacy(name: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(name) ?? localStorage.getItem(LEGACY_PERSIST_KEY);
  } catch {
    return null;
  }
}

function clearLocalLegacy(name: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(name);
    localStorage.removeItem(LEGACY_PERSIST_KEY);
  } catch {
    /* ignore */
  }
}

function hasIdb() {
  return typeof window !== "undefined" && "indexedDB" in window;
}

async function writeRaw(name: string, value: string) {
  if (!hasIdb()) {
    localStorage.setItem(name, value);
    return;
  }
  const db = await getDb();
  await idbSet(db, name, value);
}

/**
 * Stockage Zustand pour les gros jeux de données (au-delà du quota localStorage ~5 Mo).
 *
 * La sérialisation JSON (coûteuse sur des dizaines de milliers de lignes) et l'écriture
 * sont différées et regroupées : seule la dernière valeur d'une rafale est écrite.
 * Une écriture en attente est forcée quand l'onglet passe en arrière-plan ou se ferme.
 */
export function createIdbStorage<S>(): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let legacyCleared = false;

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return chain;
    const { name, value } = pending;
    pending = null;
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch (error) {
      console.error("DataClira: sérialisation du workbench impossible", error);
      return chain;
    }
    chain = chain
      .then(() => writeRaw(name, serialized))
      .then(() => {
        if (!legacyCleared) {
          clearLocalLegacy(name);
          legacyCleared = true;
        }
      })
      .catch((error) => {
        console.error("DataClira: échec de sauvegarde locale", error);
      });
    return chain;
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => void flush());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void flush();
    });
  }

  return {
    async getItem(name) {
      if (typeof window === "undefined") return null;
      let raw: string | null;
      if (!hasIdb()) {
        raw = readLocalLegacy(name);
      } else {
        const db = await getDb();
        raw = await idbGet(db, name);
        if (raw == null) {
          const legacy = readLocalLegacy(name);
          if (legacy != null) {
            await idbSet(db, name, legacy);
            clearLocalLegacy(name);
          }
          raw = legacy;
        }
      }
      return raw == null ? null : (JSON.parse(raw) as StorageValue<S>);
    },
    setItem(name, value) {
      if (typeof window === "undefined") return;
      pending = { name, value };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), WRITE_DEBOUNCE_MS);
    },
    async removeItem(name) {
      if (typeof window === "undefined") return;
      pending = null;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      clearLocalLegacy(name);
      if (!hasIdb()) return;
      await chain;
      const db = await getDb();
      await idbRemove(db, name);
    },
  };
}

function tableRequest<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return getDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(TABLE_STORE, mode);
        const request = run(tx.objectStore(TABLE_STORE));
        tx.oncomplete = () => resolve(request ? request.result : undefined);
        tx.onerror = () => reject(tx.error ?? new Error("Accès IndexedDB impossible"));
        tx.onabort = () => reject(tx.error ?? new Error("Transaction IndexedDB annulée"));
      }),
  );
}

/** Enregistre la table brute d'un projet (binaire, sans sérialisation JSON). */
export async function saveTable(projectId: string, table: ColumnarTable) {
  if (!hasIdb()) return;
  await tableRequest("readwrite", (store) => store.put(table, projectId));
}

/** Relit la table d'un projet ; `null` si absente ou invalide (stockage corrompu). */
export async function loadTable(projectId: string): Promise<ColumnarTable | null> {
  if (!hasIdb()) return null;
  const value = await tableRequest<unknown>("readonly", (store) => store.get(projectId));
  return isColumnarTable(value) ? value : null;
}

export async function deleteTable(projectId: string) {
  if (!hasIdb()) return;
  await tableRequest("readwrite", (store) => store.delete(projectId));
}

/** Effacement RGPD : toutes les données brutes stockées localement. */
export async function clearTables() {
  if (!hasIdb()) return;
  await tableRequest("readwrite", (store) => store.clear());
}
