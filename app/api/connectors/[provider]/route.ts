import type { NextRequest } from "next/server";
import { ConnectorError, fetchSubmissions, listForms, type ConnectorCredentials } from "@/lib/connectors/server";

/**
 * Relais KoboToolbox / ODK Central, sans stockage ni journalisation.
 * POST /api/connectors/kobo | /api/connectors/odk
 *   { action: "forms", server, token | email+password }
 *   { action: "data",  server, token | email+password, formId, maxRows }
 */
const NO_STORE = { "Cache-Control": "no-store" };

function fail(code: string, status: number) {
  return Response.json({ error: code }, { status, headers: NO_STORE });
}

function text(value: unknown, max = 2000) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (provider !== "kobo" && provider !== "odk") return fail("not_found", 404);

  // Appel réservé aux pages de DataClira (pas de relais ouvert pour d'autres sites).
  const origin = request.headers.get("origin");
  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      return fail("forbidden", 403);
    }
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
    if (originHost !== host) return fail("forbidden", 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) return fail("bad_request", 415);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("bad_request", 400);
  }
  const server = text(body.server, 500);
  if (!server) return fail("invalid_server", 400);
  const credentials: ConnectorCredentials = {
    token: text(body.token, 500),
    email: text(body.email, 320),
    password: text(body.password, 500),
  };

  try {
    if (body.action === "forms") {
      const forms = await listForms(provider, server, credentials);
      return Response.json({ forms }, { headers: NO_STORE });
    }
    if (body.action === "data") {
      const formId = text(body.formId, 300);
      if (!formId) return fail("bad_request", 400);
      const maxRows = typeof body.maxRows === "number" ? body.maxRows : 0;
      const data = await fetchSubmissions(provider, server, credentials, formId, maxRows);
      return Response.json(data, { headers: NO_STORE });
    }
    return fail("bad_request", 400);
  } catch (error) {
    if (error instanceof ConnectorError) return fail(error.code, error.status);
    return fail("upstream", 502);
  }
}
