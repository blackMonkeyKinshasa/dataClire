/**
 * Fichiers joints des fiches sur le serveur local (ADR 0034) : écrits dans le dossier
 * des données de collecte, `media/{enquête}/{fiche}/{fichier}`, jamais remplacés.
 *
 * Un fichier n'est accepté que si la fiche reçue de CET enquêteur le désigne, pour une
 * question à fichier du bon type ; taille plafonnée au type de la question.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { isMediaType, MEDIA_RULES, mediaAnswers, mediaMime } from "@/lib/collect/form";
import { CollectError } from "@/lib/collect/server/service";
import { collectDataDir, getCollectStore, type EnumeratorRecord } from "@/lib/collect/server/store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

function mediaFile(surveyId: string, submissionId: string, fileName: string) {
  return path.join(collectDataDir(), "media", surveyId, submissionId, fileName);
}

/** Question à fichier de la fiche qui désigne ce nom, sinon une erreur. */
async function locate(surveyId: string, submissionId: string, fileName: string, enumeratorId?: string) {
  if (!SAFE_ID.test(surveyId) || !UUID.test(submissionId)) throw new CollectError("not_found", 404);
  const store = getCollectStore();
  const survey = await store.getSurvey(surveyId);
  if (!survey) throw new CollectError("not_found", 404);
  const submission = (await store.listSubmissions(surveyId)).find((item) => item.id === submissionId);
  if (!submission || (enumeratorId && submission.enumeratorId !== enumeratorId)) throw new CollectError("not_found", 404);
  const form = survey.versions.find((version) => version.version === submission.version)?.form;
  const match = mediaAnswers(form?.questions ?? [], submission.answers).find((item) => item.fileName === fileName);
  if (!match || !isMediaType(match.question.type)) throw new CollectError("not_found", 404);
  return { type: match.question.type, mime: mediaMime(match.question.type, fileName)! };
}

/** Écrit le fichier d'un enquêteur (renvoi du même fichier : sans effet). */
export async function saveFieldMedia(
  enumerator: EnumeratorRecord,
  surveyId: string,
  submissionId: string,
  fileName: string,
  body: ReadableStream<Uint8Array> | null,
  declaredLength: number,
) {
  if (!enumerator.surveyIds.includes(surveyId)) throw new CollectError("not_assigned", 403);
  const { type } = await locate(surveyId, submissionId, fileName, enumerator.id);
  const max = MEDIA_RULES[type].maxBytes;
  if (declaredLength > max) throw new CollectError("too_large", 413);
  const file = mediaFile(surveyId, submissionId, fileName);
  try {
    await fs.access(file);
    return { status: "duplicate" as const };
  } catch {
    // Pas encore reçu.
  }
  if (!body) throw new CollectError("bad_request", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new CollectError("too_large", 413);
    }
    chunks.push(value);
  }
  if (!size) throw new CollectError("bad_request", 400);
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  // Écrit à côté, puis renommé : jamais de fichier à moitié écrit sous le vrai nom.
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const handle = await fs.open(tmp, "wx", 0o600);
  try {
    for (const chunk of chunks) await handle.write(chunk);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.link(tmp, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  } finally {
    await fs.unlink(tmp).catch(() => undefined);
  }
  return { status: "stored" as const, size };
}

/** Lecture par le superviseur (écran du chercheur). */
export async function readMedia(surveyId: string, submissionId: string, fileName: string) {
  const { mime } = await locate(surveyId, submissionId, fileName);
  try {
    return { mime, data: await fs.readFile(mediaFile(surveyId, submissionId, fileName)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new CollectError("media_missing", 404);
    throw error;
  }
}
