import type { NextRequest } from "next/server";
import {
  announceSetupCode,
  attemptAllowed,
  clientKey,
  currentSupervisor,
  forgetSetupCode,
  recordFailure,
  recordSuccess,
  supervisorCookie,
  setupCodeMatches,
  supervisorToken,
  verifyPassword,
} from "@/lib/collect/server/auth";
import { fail, handle, json, readJson, sameOrigin, str } from "@/lib/collect/server/http";
import { changePassword, setupOrganisation } from "@/lib/collect/server/service";
import { getCollectStore } from "@/lib/collect/server/store";

/**
 * Session superviseur.
 * GET  → { configured, signedIn, organisation? }
 * POST { action: "setup", setupCode, name, supervisorName, password }  (une seule fois ;
 *      code d'installation affiché dans le terminal du serveur ou COLLECT_SETUP_CODE)
 *      { action: "login", password } | { action: "logout" } | { action: "password", password }
 */
export async function GET(request: NextRequest) {
  try {
    const org = await getCollectStore().getOrganisation();
    if (!org) await announceSetupCode();
    const signedIn = org ? await currentSupervisor(request) : null;
    return json({
      configured: !!org,
      signedIn: !!signedIn,
      ...(signedIn ? { organisation: { name: signedIn.name, supervisorName: signedIn.supervisorName } } : {}),
    });
  } catch (error) {
    return handle(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return fail("forbidden", 403);
    const body = await readJson(request, 8 * 1024);
    const action = str(body.action, 20);
    const key = clientKey(request, "supervisor");

    if (action === "setup") {
      const setupKey = clientKey(request, "setup");
      if (!attemptAllowed(setupKey)) return fail("too_many_attempts", 429);
      if (await getCollectStore().getOrganisation()) return fail("already_configured", 409);
      if (!(await setupCodeMatches(str(body.setupCode, 200)))) {
        recordFailure(setupKey);
        return fail("wrong_setup_code", 401);
      }
      const org = await setupOrganisation({
        name: str(body.name, 200),
        supervisorName: str(body.supervisorName, 200),
        password: str(body.password, 200),
      });
      recordSuccess(setupKey);
      await forgetSetupCode();
      return json({ ok: true }, { headers: { "Set-Cookie": supervisorCookie(await supervisorToken(org), request) } });
    }

    if (action === "login") {
      if (!attemptAllowed(key)) return fail("too_many_attempts", 429);
      const org = await getCollectStore().getOrganisation();
      if (!org) return fail("not_configured", 409);
      if (!(await verifyPassword(str(body.password, 200), org.passwordHash))) {
        recordFailure(key);
        return fail("wrong_password", 401);
      }
      recordSuccess(key);
      return json({ ok: true }, { headers: { "Set-Cookie": supervisorCookie(await supervisorToken(org), request) } });
    }

    if (action === "logout") {
      return json({ ok: true }, { headers: { "Set-Cookie": supervisorCookie("", request, 0) } });
    }

    if (action === "password") {
      const org = await currentSupervisor(request);
      if (!org) return fail("unauthorized", 401);
      const next = await changePassword(org, str(body.password, 200));
      // Toutes les autres sessions tombent ; celle-ci reçoit un nouveau cookie.
      return json({ ok: true }, { headers: { "Set-Cookie": supervisorCookie(await supervisorToken(next), request) } });
    }
    return fail("bad_request");
  } catch (error) {
    return handle(error);
  }
}
