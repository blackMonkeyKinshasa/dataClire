/** Aides communes aux routes /api/collect/*. */
import type { NextRequest } from "next/server";
import { CollectError } from "@/lib/collect/server/service";

export const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return Response.json(data, { status: init.status ?? 200, headers: { ...NO_STORE, ...init.headers } });
}

export function fail(code: string, status = 400, details?: unknown) {
  return json({ error: code, ...(details ? { details } : {}) }, { status });
}

/** Requêtes qui modifient : seulement depuis les pages de l'application (protection CSRF). */
export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return request.method === "GET";
  try {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Lit un corps JSON en refusant ce qui dépasse `maxBytes`. */
export async function readJson(request: NextRequest, maxBytes = 256 * 1024): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new CollectError("bad_request", 415);
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > maxBytes) throw new CollectError("too_large", 413);
  const text = await request.text();
  if (text.length > maxBytes) throw new CollectError("too_large", 413);
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new CollectError("bad_request", 400);
  }
}

export function handle(error: unknown) {
  if (error instanceof CollectError) return fail(error.code, error.status, error.details);
  console.error("DataClira collecte :", error);
  return fail("server_error", 500);
}

export function str(value: unknown, max = 500) {
  return typeof value === "string" ? value.slice(0, max) : "";
}
