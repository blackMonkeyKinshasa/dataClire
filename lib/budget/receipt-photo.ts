/**
 * Photo du reçu d'une dépense de mission, sur le téléphone du superviseur (ADR 0025).
 *
 * - La photo est réduite sur le téléphone (JPEG, 1600 px au plus) : envoi rapide en 3G.
 * - Elle attend le réseau dans IndexedDB (une photo pèse trop pour localStorage), avec
 *   une file d'envoi : la dépense part d'abord, la photo ensuite, puis elle est rattachée.
 */
import { createOutbox } from "@/lib/collect/outbox";

/** Photo en attente d'envoi pour la dépense `clientId` (identifiant créé sur le téléphone). */
export interface PendingReceipt {
  clientId: string;
  missionId: string;
}

export const receiptOutbox = createOutbox<PendingReceipt>("dataclira-mission-receipts");

export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
/** Taille visée (ADR 0033) : un reçu lisible tient en 400 Ko ; au-delà, qualité réduite. */
export const RECEIPT_TARGET_BYTES = 400 * 1024;
const MAX_EDGE = 1600;

/** Qualité JPEG à essayer, dans l'ordre : la première sous la taille visée l'emporte. */
export const JPEG_QUALITIES = [0.75, 0.6, 0.45] as const;

/** Choix parmi les essais : le premier sous la cible, sinon le plus petit sous le maximum. */
export function pickCompressed(sizes: number[], target = RECEIPT_TARGET_BYTES, max = RECEIPT_MAX_BYTES): number {
  const fit = sizes.findIndex((size) => size <= target);
  if (fit >= 0) return fit;
  const smallest = sizes.reduce((best, size, index) => (size < sizes[best] ? index : best), 0);
  return sizes.length && sizes[smallest] <= max ? smallest : -1;
}

/** Dimensions réduites : le plus grand côté ne dépasse pas `max`, jamais agrandi. */
export function fitWithin(width: number, height: number, max = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Chemin de la photo dans le stockage : un fichier par dépense. */
export function receiptPath(agentId: string, clientId: string) {
  return `${agentId}/${clientId}.jpg`;
}

/** Réduit la photo prise (ou choisie) en JPEG ; l'orientation de l'appareil est respectée. */
export async function compressReceiptPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const size = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const tries: Blob[] = [];
  for (const quality of JPEG_QUALITIES) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) continue;
    tries.push(blob);
    if (blob.size <= RECEIPT_TARGET_BYTES) break;
  }
  const index = pickCompressed(tries.map((blob) => blob.size));
  if (index < 0) throw new Error("too_large");
  return tries[index];
}

// ---------------------------------------------------------------------------
// Photos en attente (IndexedDB, base à part de celle des fiches)
// ---------------------------------------------------------------------------
const DB_NAME = "dataclira-receipts";
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const request = action(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
  });
}

const key = (agentId: string, clientId: string) => `${agentId}:${clientId}`;

export function savePendingPhoto(agentId: string, clientId: string, photo: Blob) {
  return run("readwrite", (store) => store.put(photo, key(agentId, clientId)));
}

export async function loadPendingPhoto(agentId: string, clientId: string): Promise<Blob | null> {
  return ((await run("readonly", (store) => store.get(key(agentId, clientId)))) as Blob | undefined) ?? null;
}

export function deletePendingPhoto(agentId: string, clientId: string) {
  return run("readwrite", (store) => store.delete(key(agentId, clientId)));
}
