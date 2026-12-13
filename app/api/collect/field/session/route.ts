import type { NextRequest } from "next/server";
import { attemptAllowed, clientKey, enumeratorToken, recordFailure, recordSuccess } from "@/lib/collect/server/auth";
import { fail, handle, json, readJson, sameOrigin, str } from "@/lib/collect/server/http";
import { findEnumeratorByCode, touchEnumerator } from "@/lib/collect/server/service";

/** Connexion de l'enquêteur avec son code d'accès → jeton de 30 jours. */
export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return fail("forbidden", 403);
    const key = clientKey(request, "enumerator");
    if (!attemptAllowed(key)) return fail("too_many_attempts", 429);
    const body = await readJson(request, 4 * 1024);
    const enumerator = await findEnumeratorByCode(str(body.code, 40));
    if (!enumerator) {
      recordFailure(key);
      return fail("wrong_code", 401);
    }
    recordSuccess(key);
    await touchEnumerator(enumerator.id);
    return json({ token: await enumeratorToken(enumerator), enumerator: { id: enumerator.id, name: enumerator.name } });
  } catch (error) {
    return handle(error);
  }
}
