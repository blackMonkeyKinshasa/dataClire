/**
 * Fichiers joints sur le téléphone (ADR 0034) : photo, signature, dessin, photo annotée,
 * son, vidéo, fichier.
 *
 * - Le fichier est écrit dans IndexedDB AVANT que la réponse (son nom) n'entre dans la
 *   fiche : une fiche ne désigne jamais un fichier absent du téléphone.
 * - Il part après l'accusé de la fiche, un par un, et réessaie à chaque « Envoyer » ;
 *   une coupure ne fait que retarder l'envoi. Le serveur l'accepte seulement si la fiche
 *   reçue le désigne, pour une question du bon type.
 * - Une fiche dont un fichier n'est pas reçu ne peut pas être effacée du téléphone.
 */
import { isMediaType, MEDIA_RULES, mediaAnswers, newSubmissionId, type MediaType, type Question } from "@/lib/collect/form";
import { compressReceiptPhoto } from "@/lib/budget/receipt-photo";
import {
  allMedia,
  allRecords,
  currentForms,
  deleteMedia,
  getForm,
  formKey,
  getMedia,
  mediaKey,
  putMedia,
  type LocalMedia,
  type LocalRecord,
  type Session,
} from "@/lib/collect/client/db";
import { cloudUploadMedia } from "@/lib/collect/client/cloud";
import { SessionExpired } from "@/lib/collect/client/sync";

export class MediaError extends Error {}

const EXT_BY_MIME: Record<string, string> = {};
for (const rule of Object.values(MEDIA_RULES)) for (const [ext, mime] of Object.entries(rule.types)) EXT_BY_MIME[mime] ??= ext;

/** Extension acceptée pour ce fichier et ce type de question, sinon null. */
export function mediaExtension(type: MediaType, mime: string, name = ""): string | null {
  const types = MEDIA_RULES[type].types;
  const base = mime.split(";")[0].trim().toLowerCase();
  const byMime = Object.entries(types).find(([, value]) => value === base)?.[0];
  if (byMime) return byMime;
  // Type MIME absent ou générique (certains Android) : l'extension du nom fait foi.
  const ext = /\.([a-z0-9]{2,4})$/i.exec(name)?.[1]?.toLowerCase();
  if (ext === "jpeg" && types.jpg) return "jpg";
  if (ext && types[ext]) return ext;
  // Enregistreurs : « audio/x-m4a », « video/x-matroska »… on retient la famille.
  if (type === "audio" && base.startsWith("audio/"))
    return base.includes("mp4") || base.includes("m4a") ? "m4a" : base.includes("ogg") ? "ogg" : base.includes("mpeg") ? "mp3" : "webm";
  if (type === "video" && base.startsWith("video/")) return base.includes("quicktime") ? "mov" : base.includes("webm") ? "webm" : "mp4";
  return null;
}

/**
 * Garde le fichier sur le téléphone et renvoie le nom à mettre dans la réponse.
 * Les photos sont réduites (JPEG 1600 px) ; signature et dessin arrivent déjà en PNG.
 */
export async function storeMedia(recordId: string, question: Question, input: Blob, originalName = ""): Promise<{ fileName: string; size: number }> {
  if (!isMediaType(question.type)) throw new MediaError("not_media");
  let blob = input;
  if (question.type === "photo" || question.type === "annotate") {
    if (input.type !== "image/jpeg" || input.size > 450 * 1024) blob = await compressReceiptPhoto(input);
  }
  const ext = question.type === "photo" || question.type === "annotate" ? "jpg" : mediaExtension(question.type, blob.type, originalName);
  if (!ext) throw new MediaError("bad_type");
  const rule = MEDIA_RULES[question.type];
  if (blob.size < 1) throw new MediaError("empty");
  if (blob.size > rule.maxBytes) throw new MediaError("too_large");
  const fileName = `${newSubmissionId()}.${ext}`;
  await putMedia({
    key: mediaKey(recordId, fileName),
    recordId,
    fileName,
    question: question.name,
    mime: rule.types[ext],
    size: blob.size,
    blob,
    createdAt: new Date().toISOString(),
  });
  return { fileName, size: blob.size };
}

/** Fichier remplacé ou effacé avant l'envoi : il n'a plus de raison d'occuper la place. */
export async function discardMedia(recordId: string, fileName: string | null | undefined) {
  if (!fileName) return;
  const media = await getMedia(recordId, fileName);
  if (media && !media.uploadedAt) await deleteMedia([media.key]);
}

async function questionsOf(record: LocalRecord): Promise<Question[]> {
  return (await getForm(formKey(record.surveyId, record.version)))?.form.questions ?? [];
}

/** Fichiers des fiches confirmées de cet enquêteur, pas encore reçus par le serveur. */
async function pendingFor(session: Session): Promise<Array<{ record: LocalRecord; media: LocalMedia }>> {
  const records = (await allRecords()).filter((record) => record.enumeratorId === session.enumerator.id && record.status === "sent");
  const byRecord = new Map(records.map((record) => [record.id, record]));
  const out: Array<{ record: LocalRecord; media: LocalMedia }> = [];
  const forms = new Map<string, Question[]>();
  const orphans: string[] = [];
  for (const media of await allMedia()) {
    if (media.uploadedAt) continue;
    const record = byRecord.get(media.recordId);
    if (!record) continue;
    const key = formKey(record.surveyId, record.version);
    if (!forms.has(key)) forms.set(key, await questionsOf(record));
    // Seuls les fichiers que la fiche envoyée désigne partent (un fichier remplacé est oublié).
    if (!mediaAnswers(forms.get(key)!, record.answers).some((item) => item.fileName === media.fileName)) {
      orphans.push(media.key);
      continue;
    }
    out.push({ record, media });
  }
  // Fichier que la fiche envoyée ne désigne plus (remplacé, question devenue cachée) : effacé.
  if (orphans.length) await deleteMedia(orphans);
  return out;
}

async function uploadLocal(session: Session, record: LocalRecord, media: LocalMedia) {
  const response = await fetch("/api/collect/field/media", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.token}`,
      "Content-Type": media.mime,
      "X-Survey-Id": record.surveyId,
      "X-Submission-Id": record.id,
      "X-File-Name": media.fileName,
    },
    body: media.blob,
    cache: "no-store",
    // Un fichier lourd sur un réseau lent : 5 minutes avant de réessayer plus tard.
    signal: AbortSignal.timeout(300_000),
  });
  if (response.status === 401) throw new SessionExpired();
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new MediaError(data.error ?? `http_${response.status}`);
  }
}

/** Envoie les fichiers en attente ; une coupure réseau arrête la boucle (reprise au prochain envoi). */
export async function sendPendingMedia(session: Session): Promise<{ sent: number; pending: number }> {
  const queue = await pendingFor(session);
  let sent = 0;
  for (const { record, media } of queue) {
    try {
      if (session.mode === "cloud") await cloudUploadMedia(record.surveyId, record.id, media.fileName, media.blob, media.mime);
      else await uploadLocal(session, record, media);
      await putMedia({ ...media, uploadedAt: new Date().toISOString(), lastError: undefined });
      sent += 1;
    } catch (error) {
      if (error instanceof SessionExpired) throw error;
      const network = error instanceof TypeError || (error instanceof Error && (error.name === "TimeoutError" || error.message === "network"));
      await putMedia({ ...media, lastError: network ? "network" : error instanceof Error ? error.message : "error" });
      if (network) break;
    }
  }
  return { sent, pending: queue.length - sent };
}

/** Nombre de fichiers en attente (affichage), toutes fiches confirmées de cet enquêteur. */
export async function pendingMediaCount(session: Session): Promise<number> {
  return (await pendingFor(session)).length;
}

/** Les formulaires reçus contiennent-ils des questions à fichier ? (aide à l'affichage) */
export async function formsHaveMedia(): Promise<boolean> {
  return (await currentForms()).some((form) => form.form.questions.some((question) => isMediaType(question.type)));
}
