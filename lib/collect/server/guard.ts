/** Accès superviseur : session valide + requête venant de l'application. */
import type { NextRequest } from "next/server";
import { currentSupervisor } from "@/lib/collect/server/auth";
import { fail, handle, sameOrigin } from "@/lib/collect/server/http";
import type { Organisation } from "@/lib/collect/server/store";

export async function asSupervisor(request: NextRequest, run: (org: Organisation) => Promise<Response>) {
  try {
    if (!sameOrigin(request)) return fail("forbidden", 403);
    const org = await currentSupervisor(request);
    if (!org) return fail("unauthorized", 401);
    return await run(org);
  } catch (error) {
    return handle(error);
  }
}
