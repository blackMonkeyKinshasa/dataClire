/**
 * Identifiants Kobo / ODK gardés sur cet ordinateur, chiffrés (AES-GCM 256).
 *
 * - La clé de chiffrement est créée sur l'appareil par le navigateur (Web Crypto),
 *   marquée « non exportable » et rangée dans IndexedDB : aucun code, pas même
 *   celui de l'application, ne peut lire ses octets ; elle ne sert qu'ici.
 * - Seul le texte chiffré (+ son vecteur d'initialisation) est écrit dans le stockage
 *   local, jamais dans le projet : un export, une sauvegarde ou une future synchro
 *   cloud du projet n'emporte pas le jeton.
 * - Limite honnête : quelqu'un qui utilise cette session de l'ordinateur, dans ce
 *   navigateur, peut faire déchiffrer le jeton par l'application. « Oublier le jeton »
 *   l'efface.
 */
import type { ConnectorAccess } from "@/lib/connectors/client";

const DB = "dataclira-secrets";
const STORE = "keys";
const KEY_ID = "device-aes-gcm";
const PREFIX = "dataclira:cred:";

function toBase64(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function fromBase64(text: string) {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

/** Chiffre un texte avec une clé AES-GCM (IV aléatoire de 96 bits par message). */
export async function encryptText(key: CryptoKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return JSON.stringify({ v: 1, iv: toBase64(iv), data: toBase64(new Uint8Array(data)) });
}

/** Déchiffre ; `null` si le texte a été modifié ou vient d'une autre clé (autre ordinateur). */
export async function decryptText(key: CryptoKey, sealed: string): Promise<string | null> {
  try {
    const { iv, data } = JSON.parse(sealed) as { iv: string; data: string };
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, key, fromBase64(data));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export function generateDeviceKey() {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function openDb() {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  return request(open);
}

let deviceKey: Promise<CryptoKey> | null = null;

/** Clé de l'appareil : lue dans IndexedDB, créée au premier usage. */
function getDeviceKey() {
  deviceKey ??= (async () => {
    const db = await openDb();
    const existing = await request(db.transaction(STORE).objectStore(STORE).get(KEY_ID));
    if (existing) return existing as CryptoKey;
    const key = await generateDeviceKey();
    await request(db.transaction(STORE, "readwrite").objectStore(STORE).put(key, KEY_ID));
    return key;
  })();
  return deviceKey;
}

export function canStoreCredentials() {
  return typeof window !== "undefined" && !!window.crypto?.subtle && typeof indexedDB !== "undefined";
}

export async function saveCredentials(projectId: string, access: ConnectorAccess) {
  const sealed = await encryptText(await getDeviceKey(), JSON.stringify(access));
  window.localStorage.setItem(PREFIX + projectId, sealed);
}

export async function loadCredentials(projectId: string): Promise<ConnectorAccess | null> {
  if (!canStoreCredentials()) return null;
  const sealed = window.localStorage.getItem(PREFIX + projectId);
  if (!sealed) return null;
  const plain = await decryptText(await getDeviceKey(), sealed);
  return plain ? (JSON.parse(plain) as ConnectorAccess) : null;
}

export function hasCredentials(projectId: string) {
  return typeof window !== "undefined" && window.localStorage.getItem(PREFIX + projectId) !== null;
}

export function forgetCredentials(projectId: string) {
  window.localStorage.removeItem(PREFIX + projectId);
}
