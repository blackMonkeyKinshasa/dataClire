import type { NextRequest } from "next/server";
import { ConnectorError, fetchFormDefinition, fetchSubmissions, listForms, type ConnectorCredentials } from "@/lib/connectors/server";
import { clientKey, RateLimiter } from "@/lib/server/rate-limit";

/**
 * Relais KoboToolbox / ODK Central, sans stockage ni journalisation.
 * POST /api/connectors/kobo | /api/connectors/odk
 *   { action: "forms", server, token | email+password }
 *   { action: "data",  server, token | email+password, formId, maxRows }
 *   { action: "definition", server, token | email+password, formId } → questions (XLSForm)
 */
const NO_STORE = { "Cache-Control": "no-store" };

function fail(code: string, status: number) {
  return Response.json({ error: code }, { status, headers: NO_STORE });
}

function text(value: unknown, max = 2000) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** 60 appels au relais par adresse et par 10 minutes (240 pour le compteur partagé). */
const relayLimiter = new RateLimiter(60, 10 * 60 * 1000);

export async function POST(request: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (provider !== "kobo" && provider !== "odk") return fail("not_found", 404);

  // Appel réservé aux pages de DataClira : un navigateur envoie toujours `Origin` sur
  // un POST. Sans lui, ce n'est pas une page de l'application → refusé. (Un client
  // hors navigateur peut inventer l'en-tête : la limite de débit ci-dessous et le
  // contrôle des adresses restent alors la protection.)
  const origin = request.headers.get("origin");
  if (!origin) return fail("forbidden", 403);
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    return fail("forbidden", 403);
  }
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  if (originHost !== host) return fail("forbidden", 403);
  if (!relayLimiter.consume(clientKey(request, "connector"))) return fail("too_many_requests", 429);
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
    if (body.action === "definition") {
      const formId = text(body.formId, 300);
      if (!formId) return fail("bad_request", 400);
      const sheets = await fetchFormDefinition(provider, server, credentials, formId);
      return Response.json({ sheets }, { headers: NO_STORE });
    }
    return fail("bad_request", 400);
  } catch (error) {
    if (error instanceof ConnectorError) return fail(error.code, error.status);
    return fail("upstream", 502);
  }
}
