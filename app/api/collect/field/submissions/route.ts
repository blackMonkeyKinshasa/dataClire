import type { NextRequest } from "next/server";
import { currentEnumerator } from "@/lib/collect/server/auth";
import { fail, handle, json, readJson, sameOrigin } from "@/lib/collect/server/http";
import { receiveSubmissions } from "@/lib/collect/server/service";

/**
 * Envoi d'un lot de fiches (50 au plus). Réponse : un accusé par fiche.
 * Renvoyer la même fiche est sans danger (« duplicate ») : le téléphone peut réessayer
 * autant que nécessaire après une coupure réseau.
 */
export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return fail("forbidden", 403);
    const enumerator = await currentEnumerator(request);
    if (!enumerator) return fail("unauthorized", 401);
    const body = await readJson(request, 5 * 1024 * 1024);
    return json({ acks: await receiveSubmissions(enumerator, body.submissions) });
  } catch (error) {
    return handle(error);
  }
}
