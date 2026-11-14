import { LEGACY_PERSIST_KEY } from "@/lib/brand";

const DB_NAME = "dataclera-persist";
const STORE_NAME = "kv";
const DB_VERSION = 1;

type KvStorage = {
  getItem: (name: string) => Promise<string | null>;
  setItem: (name: string, value: string) => Promise<void>;
  removeItem: (name: string) => Promise<void>;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB indisponible"));
  });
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

/** Stockage Zustand capable de garder les gros jeux de données (au-delà du quota localStorage ~5 Mo). */
export function createIdbStorage(): KvStorage {
  return {
    async getItem(name) {
      if (typeof window === "undefined" || !("indexedDB" in window)) {
        return readLocalLegacy(name);
      }
      const db = await openDb();
      try {
        const existing = await idbGet(db, name);
        if (existing != null) return existing;
        const legacy = readLocalLegacy(name);
        if (legacy != null) {
          await idbSet(db, name, legacy);
          clearLocalLegacy(name);
        }
        return legacy;
      } finally {
        db.close();
      }
    },
    async setItem(name, value) {
      if (typeof window === "undefined") return;
      if (!("indexedDB" in window)) {
        localStorage.setItem(name, value);
        return;
      }
      const db = await openDb();
      try {
        await idbSet(db, name, value);
        clearLocalLegacy(name);
      } finally {
        db.close();
      }
    },
    async removeItem(name) {
      if (typeof window === "undefined") return;
      clearLocalLegacy(name);
      if (!("indexedDB" in window)) return;
      const db = await openDb();
      try {
        await idbRemove(db, name);
      } finally {
        db.close();
      }
    },
  };
}
