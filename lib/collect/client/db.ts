/**
 * Stockage sur le téléphone de l'enquêteur (IndexedDB).
 *
 * Règles anti-perte :
 * - chaque réponse est écrite immédiatement (transaction terminée = donnée sur le disque) ;
 * - une fiche n'est jamais effacée automatiquement, même envoyée : seul l'enquêteur peut
 *   effacer les fiches DÉJÀ confirmées par le serveur, après confirmation ;
 * - la déconnexion ne touche pas aux fiches (seul le jeton est oublié) ;
 * - le navigateur est prié de rendre le stockage « persistant » (pas de nettoyage
 *   automatique quand le téléphone manque de place).
 */
import { isReservedKey } from "@/lib/collect/form";
import type { Answers, Question } from "@/lib/collect/form";
import type { AssignedForm } from "@/lib/collect/types";

export type RecordStatus = "draft" | "ready" | "sent" | "rejected";

export interface LocalRecord {
  id: string;
  surveyId: string;
  version: number;
  answers: Answers;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  checksum?: string;
  status: RecordStatus;
  /** Question où l'enquêteur s'est arrêté. */
  position?: number;
  attempts: number;
  lastError?: string;
  sentAt?: string;
  /** Confirmation du serveur : « conforme » ou « à vérifier ». */
  serverStatus?: "stored" | "duplicate" | "review";
  /** Enquêteur qui a saisi la fiche (un téléphone peut servir à plusieurs). */
  enumeratorId: string;
  /** Révision en vigueur sur le serveur (1 = première réception ; ADR 0030). */
  revision?: number;
  /**
   * Fiche déjà confirmée, rouverte pour correction : la version confirmée est gardée
   * ici jusqu'au nouvel accusé (pour annuler la correction, ou ne rien renvoyer si
   * aucune réponse n'a changé).
   */
  sentVersion?: SentVersion;
}

export interface SentVersion {
  answers: Answers;
  checksum: string;
  completedAt: string;
  sentAt?: string;
  serverStatus?: LocalRecord["serverStatus"];
  revision?: number;
}

/**
 * Demande de correction reçue du chercheur (mode cloud). « todo » : à traiter ;
 * « ready » : corrigée sur le téléphone, part au prochain « Envoyer ».
 */
export interface LocalQuery {
  id: string;
  /** Enquêteur à qui la demande est adressée (un téléphone peut servir à plusieurs). */
  enumeratorId: string;
  submissionId: string;
  surveyId: string;
  surveyTitle: string;
  version: number;
  message: string;
  fields: string[];
  /** Réponses en vigueur de la fiche (corrections déjà validées comprises). */
  answers: Answers;
  questions: Question[];
  enteredBy: string | null;
  completedAt: string | null;
  /** Date de la demande (change si le chercheur la redemande ou la confie à un autre). */
  requestedAt: string;
  status: "todo" | "ready";
  /** Nouvelles valeurs saisies (questions signalées seulement). */
  corrections: Answers;
  note: string;
  updatedAt: string;
  lastError?: string;
}

export interface Session {
  /** Jeton du serveur local ; vide en mode cloud (session Supabase gardée à part). */
  token: string;
  /** « cloud » : Supabase ; absent : serveur local (sessions créées avant le cloud comprises). */
  mode?: "cloud";
  /** Projet de recherche (mode cloud), pour l'affichage. */
  project?: string;
  enumerator: { id: string; name: string };
  /** Superviseur de terrain (mode cloud, ADR 0019) : suit ses équipes, ne saisit pas. */
  role?: "supervisor";
  signedInAt: string;
}

const DB_NAME = "dataclira-collect";
const DB_VERSION = 3;

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("forms")) db.createObjectStore("forms");
      if (!db.objectStoreNames.contains("records")) {
        const store = db.createObjectStore("records", { keyPath: "id" });
        store.createIndex("status", "status");
      }
      // v2 : demandes de correction.
      if (!db.objectStoreNames.contains("queries")) db.createObjectStore("queries", { keyPath: "id" });
      // v3 : fichiers joints des fiches (ADR 0034).
      if (!db.objectStoreNames.contains("media")) {
        const media = db.createObjectStore("media", { keyPath: "key" });
        media.createIndex("recordId", "recordId");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Une autre fenêtre met la base à jour : on se ferme proprement, elle sera rouverte.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode, { durability: "strict" } as IDBTransactionOptions);
        let result: T;
        const request = action(tx.objectStore(store));
        if (request) request.onsuccess = () => (result = request.result);
        // On ne répond qu'une fois la transaction validée (écriture réellement faite).
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error("aborted"));
      }),
  );
}

export async function getSession(): Promise<Session | null> {
  return ((await run("meta", "readonly", (s) => s.get("session"))) as Session | undefined) ?? null;
}

export function saveSession(session: Session | null) {
  return run<unknown>("meta", "readwrite", (s) => {
    if (session) s.put(session, "session");
    else s.delete("session");
  });
}

export function formKey(surveyId: string, version: number) {
  return `${surveyId}@${version}`;
}

/** Garde chaque version reçue : une fiche commencée continue sur sa version. */
export async function saveForms(forms: AssignedForm[]) {
  await run("forms", "readwrite", (s) => {
    for (const form of forms) s.put(form, formKey(form.surveyId, form.version));
  });
  await run("meta", "readwrite", (s) => s.put(forms.map((form) => formKey(form.surveyId, form.version)), "currentForms"));
}

export async function currentForms(): Promise<AssignedForm[]> {
  const keys = ((await run("meta", "readonly", (s) => s.get("currentForms"))) as string[] | undefined) ?? [];
  const forms = await Promise.all(keys.map((key) => getForm(key)));
  return forms.filter((form): form is AssignedForm => !!form);
}

export async function getForm(key: string): Promise<AssignedForm | null> {
  return ((await run("forms", "readonly", (s) => s.get(key))) as AssignedForm | undefined) ?? null;
}

export function putRecord(record: LocalRecord) {
  return run("records", "readwrite", (s) => s.put(record));
}

export async function getRecord(id: string): Promise<LocalRecord | null> {
  return ((await run("records", "readonly", (s) => s.get(id))) as LocalRecord | undefined) ?? null;
}

export async function allRecords(): Promise<LocalRecord[]> {
  const records = ((await run("records", "readonly", (s) => s.getAll())) as LocalRecord[]) ?? [];
  return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function allQueries(): Promise<LocalQuery[]> {
  const queries = ((await run("queries", "readonly", (s) => s.getAll())) as LocalQuery[]) ?? [];
  return queries.sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
}

export function putQuery(query: LocalQuery) {
  return run("queries", "readwrite", (s) => s.put(query));
}

export function deleteQueries(ids: string[]) {
  return run<unknown>("queries", "readwrite", (s) => {
    for (const id of ids) s.delete(id);
  });
}

/**
 * Fichier joint d'une fiche (ADR 0034) : gardé sur le téléphone jusqu'à l'accusé du
 * serveur, puis jusqu'à l'effacement de la fiche par l'enquêteur.
 */
export interface LocalMedia {
  /** `{fiche}/{nom du fichier}`. */
  key: string;
  recordId: string;
  fileName: string;
  question: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: string;
  /** Accusé de réception du serveur (fichier écrit). */
  uploadedAt?: string;
  lastError?: string;
}

export const mediaKey = (recordId: string, fileName: string) => `${recordId}/${fileName}`;

export function putMedia(media: LocalMedia) {
  return run("media", "readwrite", (s) => s.put(media));
}

export async function getMedia(recordId: string, fileName: string): Promise<LocalMedia | null> {
  return ((await run("media", "readonly", (s) => s.get(mediaKey(recordId, fileName)))) as LocalMedia | undefined) ?? null;
}

export async function recordMedia(recordId: string): Promise<LocalMedia[]> {
  return ((await run("media", "readonly", (s) => s.index("recordId").getAll(recordId))) as LocalMedia[]) ?? [];
}

/** Métadonnées de tous les fichiers (sans relire les fichiers eux-mêmes plus que nécessaire). */
export async function allMedia(): Promise<LocalMedia[]> {
  return ((await run("media", "readonly", (s) => s.getAll())) as LocalMedia[]) ?? [];
}

export function deleteMedia(keys: string[]) {
  return run<unknown>("media", "readwrite", (s) => {
    for (const key of keys) s.delete(key);
  });
}

/**
 * Efface seulement des fiches confirmées par le serveur, dont tous les fichiers joints
 * ont aussi été reçus (sinon la fiche reste : son fichier n'existe que sur ce téléphone).
 */
export async function deleteSentRecords(ids: string[]) {
  const records = await Promise.all(ids.map((id) => getRecord(id)));
  const deletable: string[] = [];
  const mediaKeys: string[] = [];
  for (const record of records) {
    if (record?.status !== "sent") continue;
    const media = await recordMedia(record.id);
    if (media.some((item) => !item.uploadedAt)) continue;
    deletable.push(record.id);
    mediaKeys.push(...media.map((item) => item.key));
  }
  await run("records", "readwrite", (s) => {
    for (const id of deletable) s.delete(id);
  });
  if (mediaKeys.length) await deleteMedia(mediaKeys);
  return deletable.length;
}

/** Brouillon jamais commencé (aucune réponse) : peut être abandonné. */
export async function discardEmptyDraft(id: string) {
  const record = await getRecord(id);
  // La zone choisie en ouvrant la fiche ne compte pas comme une réponse.
  if (!record || record.status !== "draft" || Object.keys(record.answers).some((key) => !isReservedKey(key))) return false;
  await run("records", "readwrite", (s) => s.delete(id));
  const media = await recordMedia(id);
  if (media.length) await deleteMedia(media.map((item) => item.key));
  return true;
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function storageEstimate() {
  try {
    return (await navigator.storage?.estimate?.()) ?? null;
  } catch {
    return null;
  }
}
