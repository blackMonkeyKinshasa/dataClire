import type { NextRequest } from "next/server";
import { currentEnumerator } from "@/lib/collect/server/auth";
import { fail, handle, json, sameOrigin } from "@/lib/collect/server/http";
import { saveFieldMedia } from "@/lib/collect/server/media";

/**
 * Fichier joint d'une fiche déjà reçue (ADR 0034). Le corps est le fichier lui-même ;
 * l'enquête, la fiche et le nom arrivent en en-têtes. Renvoi du même fichier : sans effet.
 */
export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return fail("forbidden", 403);
    const enumerator = await currentEnumerator(request);
    if (!enumerator) return fail("unauthorized", 401);
    const result = await saveFieldMedia(
      enumerator,
      request.headers.get("x-survey-id") ?? "",
      request.headers.get("x-submission-id") ?? "",
      request.headers.get("x-file-name") ?? "",
      request.body,
      Number(request.headers.get("content-length") ?? 0),
    );
    return json(result);
  } catch (error) {
    return handle(error);
  }
}
