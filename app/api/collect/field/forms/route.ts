import type { NextRequest } from "next/server";
import { currentEnumerator } from "@/lib/collect/server/auth";
import { fail, handle, json } from "@/lib/collect/server/http";
import { assignedForms } from "@/lib/collect/server/service";

/** Questionnaires publiés attribués à l'enquêteur (dernière version). */
export async function GET(request: NextRequest) {
  try {
    const enumerator = await currentEnumerator(request);
    if (!enumerator) return fail("unauthorized", 401);
    return json({ enumerator: { id: enumerator.id, name: enumerator.name }, forms: await assignedForms(enumerator) });
  } catch (error) {
    return handle(error);
  }
}
