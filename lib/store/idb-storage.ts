import type { PersistStorage, StorageValue } from "zustand/middleware";
import { APP_PERSIST_KEY, LEGACY_PERSIST_KEY, PERSIST_DB_NAME } from "@/lib/brand";
import { isColumnarTable, type ColumnarTable } from "@/lib/engine/table";

const DB_NAME = PERSIST_DB_NAME;
const STORE_NAME = "kv";
/** Tables colonnaires par projet (clonage structuré natif : tableaux typés, pas de JSON). */
const TABLE_STORE = "tables";
const DB_VERSION = 2;
/** Regroupe les rafales de mises à jour (saisie, recompute de tous les projets…). */
const WRITE_DEBOUNCE_MS = 400;
/**
 * Délai maximal avant écriture : sans lui, une suite de mises à jour rapprochées
 * repousse indéfiniment la sauvegarde, et tout reposait sur l'écriture de `pagehide`
 * (asynchrone, interrompue par un rechargement) — projets perdus.
 */
const WRITE_MAX_DELAY_MS = 2000;

/** Même contenu persisté (références identiques clé par clé) : rien à écrire. */
function sameState(a: unknown, b: unknown) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
}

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

/** L'ancienne clé « omnidata » ne revient qu'à l'espace historique, jamais à un compte. */
function readLocalLegacy(name: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(name) ?? (name === APP_PERSIST_KEY ? localStorage.getItem(LEGACY_PERSIST_KEY) : null);
  } catch {
    return null;
  }
}

function clearLocalLegacy(name: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(name);
    if (name === APP_PERSIST_KEY) localStorage.removeItem(LEGACY_PERSIST_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Copie de secours synchrone (localStorage) de la dernière écriture en attente quand la
 * page se ferme : l'écriture IndexedDB lancée sur `pagehide` est asynchrone et peut être
 * interrompue (rechargement, fermeture d'onglet juste après une modification).
 */
function unsavedKey(name: string) {
  return `${name}:unsaved`;
}

function savedAtOf(serialized: string | null): number {
  if (!serialized) return -1;
  try {
    const value = JSON.parse(serialized) as { savedAt?: unknown };
    return typeof value.savedAt === "number" ? value.savedAt : 0;
  } catch {
    return -1;
  }
}

function readUnsaved(name: string): string | null {
  try {
    return localStorage.getItem(unsavedKey(name));
  } catch {
    return null;
  }
}

function dropUnsaved(name: string, onlyIf?: string) {
  try {
    if (onlyIf === undefined || localStorage.getItem(unsavedKey(name)) === onlyIf) {
      localStorage.removeItem(unsavedKey(name));
    }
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
export function createIdbStorage<S>(): PersistStorage<S> & { flush: () => Promise<void> } {
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Début de la rafale en attente (pour WRITE_MAX_DELAY_MS). */
  let pendingSince = 0;
  /** Dernier état confié à l'écriture (en attente ou écrit). */
  let lastState: unknown = null;
  let chain: Promise<void> = Promise.resolve();
  let legacyCleared = false;

  /** `closing` : la page se ferme, une copie synchrone de secours est aussi écrite. */
  function flush(closing = false) {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return chain;
    const { name, value } = pending;
    pending = null;
    let serialized: string;
    try {
      // `savedAt` départage IndexedDB et la copie de secours au chargement suivant.
      serialized = JSON.stringify({ ...value, savedAt: Date.now() });
    } catch (error) {
      console.error("DataClira: sérialisation du workbench impossible", error);
      return chain;
    }
    if (closing && hasIdb()) {
      try {
        localStorage.setItem(unsavedKey(name), serialized);
      } catch {
        /* quota : l'écriture IndexedDB reste tentée */
      }
    }
    chain = chain
      .then(() => writeRaw(name, serialized))
      .then(() => {
        dropUnsaved(name, serialized);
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
    window.addEventListener("pagehide", () => void flush(true));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void flush(true);
    });
  }

  return {
    /** Écrit tout de suite la valeur en attente (avant un changement d'espace). */
    flush: () => flush(),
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
        // Copie de secours plus récente que IndexedDB : la page s'est fermée avant la fin
        // de la dernière écriture.
        const unsaved = readUnsaved(name);
        if (unsaved != null) {
          if (savedAtOf(unsaved) > savedAtOf(raw)) {
            await idbSet(db, name, unsaved);
            raw = unsaved;
          }
          dropUnsaved(name);
        }
      }
      return raw == null ? null : (JSON.parse(raw) as StorageValue<S>);
    },
    setItem(name, value) {
      if (typeof window === "undefined") return;
      // Changements hors périmètre persisté (statut du moteur, hydratation…) : ni écriture
      // ni report de l'écriture en attente.
      if (sameState(value.state, lastState) && (!pending || pending.name === name)) return;
      // Changement d'espace (autre compte) : l'écriture en attente part sous son propre nom
      // au lieu d'être remplacée.
      if (pending && pending.name !== name) void flush();
      lastState = value.state;
      const now = Date.now();
      if (!pending) pendingSince = now;
      pending = { name, value };
      if (timer) clearTimeout(timer);
      const remaining = WRITE_MAX_DELAY_MS - (now - pendingSince);
      timer = setTimeout(() => void flush(), Math.max(0, Math.min(WRITE_DEBOUNCE_MS, remaining)));
    },
    async removeItem(name) {
      if (typeof window === "undefined") return;
      pending = null;
      lastState = null;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      clearLocalLegacy(name);
      dropUnsaved(name);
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

/**
 * Déplace l'espace `from` vers `to` (clé de persistance) si `to` est vide et si `accept`
 * reconnaît le contenu (ex. projets enregistrés par ce compte avant le cloisonnement).
 * Rien n'est supprimé tant que la copie n'est pas écrite.
 */
export async function moveWorkspace(from: string, to: string, accept: (state: unknown) => boolean): Promise<boolean> {
  if (typeof window === "undefined" || from === to) return false;
  if (!hasIdb()) {
    try {
      if (localStorage.getItem(to) != null) return false;
      const raw = readLocalLegacy(from);
      if (raw == null || !accept(stateOf(raw))) return false;
      localStorage.setItem(to, raw);
      clearLocalLegacy(from);
      return true;
    } catch {
      return false;
    }
  }
  const db = await getDb();
  if ((await idbGet(db, to)) != null || readUnsaved(to) != null) return false;
  let raw = (await idbGet(db, from)) ?? readLocalLegacy(from);
  const unsaved = readUnsaved(from);
  if (unsaved != null && savedAtOf(unsaved) > savedAtOf(raw)) raw = unsaved;
  if (raw == null || !accept(stateOf(raw))) return false;
  await idbSet(db, to, raw);
  await idbRemove(db, from);
  clearLocalLegacy(from);
  dropUnsaved(from);
  return true;
}

function stateOf(serialized: string): unknown {
  try {
    return (JSON.parse(serialized) as { state?: unknown }).state ?? null;
  } catch {
    return null;
  }
}
