/**
 * Synchronisation téléphone ↔ serveur (serveur local, ou Supabase en mode cloud).
 *
 * - Les fiches ne partent QUE sur demande de l'enquêteur (bouton « Envoyer ») : il peut
 *   relire et corriger une fiche terminée avant. Les synchronisations automatiques ne
 *   font que recevoir les questionnaires à jour (et vérifier que l'accès est valide).
 * - Envoi par lots de 20 ; une fiche ne passe à « envoyée » qu'après l'accusé de
 *   réception du serveur (écrit sur son disque). Coupure en plein envoi = on renvoie,
 *   le serveur reconnaît la fiche (même identifiant, même empreinte) : aucun doublon.
 * - Une fiche refusée reste sur le téléphone avec la raison.
 * - Une fiche déjà confirmée peut être renvoyée, telle quelle ou corrigée (ADR 0030) :
 *   même identifiant, donc jamais de doublon côté serveur.
 * - Session expirée ou accès retiré : les fiches restent, l'enquêteur se reconnecte.
 * - Un seul envoi à la fois (verrou), même si plusieurs déclencheurs arrivent.
 */
import { submissionChecksum } from "@/lib/collect/form";
import { sendPendingMedia } from "@/lib/collect/client/media";
import { unchangedCorrection } from "@/lib/collect/client/resend";
import {
  allQueries,
  allRecords,
  currentForms,
  deleteQueries,
  putQuery,
  getSession,
  putRecord,
  saveForms,
  saveSession,
  type LocalQuery,
  type LocalRecord,
  type Session,
} from "@/lib/collect/client/db";
import type { AssignedForm, OutgoingSubmission, SubmissionAck } from "@/lib/collect/types";
import {
  cloudAnswerQuery,
  cloudForms,
  cloudQueries,
  cloudSend,
  cloudSessionValid,
  cloudSignIn,
  fieldCloudEnabled,
} from "@/lib/collect/client/cloud";

export type SyncOutcome =
  | { state: "offline" }
  | { state: "signed_out" }
  | { state: "error"; message: string }
  | {
      state: "done";
      sent: number;
      review: number;
      rejected: number;
      pending: number;
      formsUpdated: boolean;
      /** Corrections envoyées, et nouvelles demandes de correction reçues. */
      corrected: number;
      newQueries: number;
      /** Fichiers joints envoyés, et restant à envoyer (ADR 0034). */
      mediaSent: number;
      mediaPending: number;
    };

const BATCH = 20;
let running: Promise<SyncOutcome> | null = null;

export class SessionExpired extends Error {}

export async function call<T>(session: Session, path: string, init: RequestInit = {}): Promise<T> {
  // Réseau de terrain lent : 45 s par requête (lecture de la réponse comprise),
  // puis on réessaiera plus tard.
  const response = await fetch(`/api/collect/field/${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${session.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  if (response.status === 401) throw new SessionExpired();
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `http_${response.status}`);
  return data;
}

export async function signIn(code: string, captchaToken?: string): Promise<Session> {
  if (fieldCloudEnabled()) {
    const agent = await cloudSignIn(code, captchaToken);
    const session: Session = {
      token: "",
      mode: "cloud",
      project: agent.project,
      enumerator: { id: agent.id, name: agent.name },
      ...(agent.supervisor ? { role: "supervisor" as const } : {}),
      signedInAt: new Date().toISOString(),
    };
    await saveSession(session);
    return session;
  }
  const response = await fetch("/api/collect/field/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as { token?: string; enumerator?: Session["enumerator"]; error?: string };
  if (!response.ok || !data.token || !data.enumerator) throw new Error(data.error ?? `http_${response.status}`);
  const session: Session = { token: data.token, enumerator: data.enumerator, signedInAt: new Date().toISOString() };
  await saveSession(session);
  return session;
}

export async function refreshForms(session: Session): Promise<{ forms: AssignedForm[]; updated: boolean }> {
  const before = await currentForms();
  let forms: AssignedForm[];
  if (session.mode === "cloud") {
    // Code renouvelé ou accès retiré : la session ne mène plus à l'enquêteur.
    if (!(await cloudSessionValid(session.enumerator.id))) throw new SessionExpired();
    forms = await cloudForms(before);
  } else {
    ({ forms } = await call<{ forms: AssignedForm[] }>(session, "forms"));
  }
  await saveForms(forms);
  const signature = (list: AssignedForm[]) => list.map((form) => `${form.surveyId}@${form.version}:${form.status}`).toSorted().join("|");
  return { forms, updated: signature(before) !== signature(forms) };
}

/** Termine une fiche : empreinte calculée et figée, prête à partir. */
export function finalise(record: LocalRecord): LocalRecord {
  // Correction d'une fiche envoyée sans rien changer : même empreinte, aucune révision.
  if (unchangedCorrection(record)) {
    const sent = record.sentVersion!;
    return { ...record, status: "ready", completedAt: sent.completedAt, checksum: sent.checksum, updatedAt: new Date().toISOString(), lastError: undefined };
  }
  const completedAt = new Date().toISOString();
  const checksum = submissionChecksum({
    id: record.id,
    surveyId: record.surveyId,
    version: record.version,
    answers: record.answers,
    startedAt: record.startedAt,
    completedAt,
  });
  return { ...record, status: "ready", completedAt, checksum, updatedAt: completedAt, lastError: undefined };
}

function toOutgoing(record: LocalRecord): OutgoingSubmission {
  return {
    id: record.id,
    surveyId: record.surveyId,
    version: record.version,
    answers: record.answers,
    startedAt: record.startedAt,
    completedAt: record.completedAt!,
    checksum: record.checksum!,
  };
}

async function doSync(send: boolean): Promise<SyncOutcome> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { state: "offline" };
  const session = await getSession();
  if (!session) return { state: "signed_out" };
  let formsUpdated = false;
  let sent = 0;
  let review = 0;
  let rejected = 0;
  let corrected = 0;
  let newQueries = 0;
  let mediaSent = 0;
  let mediaPending = 0;
  try {
    formsUpdated = (await refreshForms(session)).updated;
    // Fiches à envoyer : terminées (et refus temporaires) de CET enquêteur.
    const queue = !send ? [] : (await allRecords()).filter(
      (record) =>
        record.enumeratorId === session.enumerator.id &&
        (record.status === "ready" || (record.status === "rejected" && record.lastError === "network")),
    );
    for (let start = 0; start < queue.length; start += BATCH) {
      const batch = queue.slice(start, start + BATCH);
      let acks: SubmissionAck[];
      try {
        if (session.mode === "cloud") {
          acks = await cloudSend(batch.map(toOutgoing));
        } else {
          ({ acks } = await call<{ acks: SubmissionAck[] }>(session, "submissions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ submissions: batch.map(toOutgoing) }),
          }));
        }
      } catch (error) {
        if (error instanceof SessionExpired) throw error;
        // Coupure réseau : on note l'essai, la fiche reste « prête » et repartira.
        for (const record of batch) await putRecord({ ...record, attempts: record.attempts + 1 });
        throw error;
      }
      const byId = new Map(acks.map((ack) => [ack.id, ack]));
      for (const record of batch) {
        const ack = byId.get(record.id);
        if (!ack) continue;
        if (ack.status === "rejected") {
          rejected += 1;
          await putRecord({ ...record, status: "rejected", attempts: record.attempts + 1, lastError: ack.reason ?? "rejected" });
        } else {
          if (ack.status === "review") review += 1;
          sent += 1;
          await putRecord({
            ...record,
            status: "sent",
            sentAt: new Date().toISOString(),
            serverStatus: ack.status,
            attempts: record.attempts + 1,
            lastError: undefined,
            // Révision confirmée par le serveur ; la version mise de côté n'a plus d'usage.
            revision: ack.revision ?? record.revision ?? 1,
            sentVersion: undefined,
          });
        }
      }
    }
    // Fichiers joints des fiches confirmées : après les fiches, un par un (ADR 0034).
    if (send) ({ sent: mediaSent, pending: mediaPending } = await sendPendingMedia(session));
    if (session.mode === "cloud") {
      // Fiches reçues : le compteur du quota (ADR 0030) suit l'envoi qui vient d'avoir lieu.
      if (sent > 0) await refreshForms(session);
      if (send) corrected = await sendCorrections(session);
      newQueries = await refreshQueries(session);
    }
  } catch (error) {
    if (error instanceof SessionExpired) {
      await saveSession(null);
      return { state: "signed_out" };
    }
    // Délai dépassé (TimeoutError) ou coupure (TypeError de fetch) : problème de réseau.
    const name = error instanceof Error ? error.name : "";
    const message = error instanceof Error ? error.message : "network";
    const network = name === "TimeoutError" || name === "AbortError" || error instanceof TypeError;
    return { state: "error", message: network ? "network" : message };
  }
  const pending = (await allRecords()).filter((record) => record.status === "ready").length;
  return { state: "done", sent, review, rejected, pending, formsUpdated, corrected, newQueries, mediaSent, mediaPending };
}

/** Corrections terminées de cet enquêteur : envoyées une par une, oubliées une fois reçues. */
async function sendCorrections(session: Session) {
  const ready = (await allQueries()).filter((query) => query.enumeratorId === session.enumerator.id && query.status === "ready");
  let done = 0;
  for (const query of ready) {
    try {
      const result = await cloudAnswerQuery(query.id, query.corrections, query.note);
      await deleteQueries([query.id]);
      if (result === "answered") done += 1;
    } catch (error) {
      await putQuery({ ...query, lastError: error instanceof Error ? error.message : "network" });
      throw error;
    }
  }
  return done;
}

/**
 * Demandes du serveur fusionnées avec le téléphone : une correction en cours est gardée ;
 * une demande redemandée ou modifiée repart « à traiter » ; une demande annulée ou
 * confiée à un autre disparaît (sauf correction prête, que le serveur ignorera).
 */
async function refreshQueries(session: Session) {
  const server = await cloudQueries();
  const local = await allQueries();
  const mine = new Map(local.filter((query) => query.enumeratorId === session.enumerator.id).map((query) => [query.id, query]));
  const now = new Date().toISOString();
  let added = 0;
  for (const item of server) {
    const known = mine.get(item.id);
    mine.delete(item.id);
    const changed = known && known.requestedAt !== item.requestedAt;
    if (!known) added += 1;
    const next: LocalQuery = {
      ...item,
      enumeratorId: session.enumerator.id,
      status: known && !changed ? known.status : "todo",
      corrections: known && !changed ? known.corrections : {},
      note: known && !changed ? known.note : "",
      updatedAt: known && !changed ? known.updatedAt : now,
      lastError: undefined,
    };
    await putQuery(next);
  }
  const gone = Array.from(mine.values()).filter((query) => query.status !== "ready").map((query) => query.id);
  if (gone.length) await deleteQueries(gone);
  return added;
}

let queued: Promise<SyncOutcome> | null = null;
let queuedSend = false;

/**
 * Une synchronisation à la fois. Demandée pendant qu'une autre tourne, elle est
 * relancée juste après : celle en cours a pu démarrer avant une connexion ou une
 * fiche terminée, son résultat ne suffit pas.
 */
export function syncNow({ send = false }: { send?: boolean } = {}): Promise<SyncOutcome> {
  if (!running) {
    running = doSync(send).finally(() => (running = null));
    return running;
  }
  // Un envoi demandé pendant une simple mise à jour attend son tour et envoie bien.
  if (send) queuedSend = true;
  if (!queued) {
    queued = running
      .catch(() => undefined)
      .then(() => {
        queued = null;
        const wantSend = queuedSend;
        queuedSend = false;
        return syncNow({ send: wantSend });
      });
  }
  return queued;
}

/** Sauvegarde complète du téléphone (fichier à transmettre si l'envoi est impossible). */
export async function exportBackup(): Promise<Blob> {
  const session = await getSession();
  const records = await allRecords();
  const forms = await currentForms();
  const queries = await allQueries().catch(() => []);
  const backup = {
    kind: "dataclira-collect-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    enumerator: session?.enumerator ?? null,
    forms: forms.map((form) => ({ surveyId: form.surveyId, version: form.version, title: form.title })),
    records,
    queries,
  };
  return new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
}
