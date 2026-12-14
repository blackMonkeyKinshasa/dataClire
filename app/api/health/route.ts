import { timingSafeEqual } from "node:crypto";
import { createServiceClient, serviceEnv } from "@/lib/supabase/service";

/**
 * Sonde de santé (ADR 0011). Appelée toutes les 5 minutes par un planificateur
 * (Vercel Cron, sonde externe) avec `Authorization: Bearer $CRON_SECRET`.
 * Vérifie Auth, l'API REST et le stockage, puis enregistre une ligne par composant
 * dans `health_checks` ; `record_db_health()` ajoute base, travaux et collecte.
 * Sans secret valide : 401, aucun détail.
 */
type Probe = { component: string; status: "ok" | "degraded" | "down"; latency_ms: number; details: Record<string, unknown> };

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function probe(component: string, url: string, init: RequestInit): Promise<Probe> {
  const started = performance.now();
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(5000), cache: "no-store" });
    const latency = Math.round(performance.now() - started);
    const status = !response.ok ? "down" : latency > 2000 ? "degraded" : "ok";
    return { component, status, latency_ms: latency, details: { http: response.status } };
  } catch (error) {
    return {
      component,
      status: "down",
      latency_ms: Math.round(performance.now() - started),
      details: { error: error instanceof Error ? error.name : "error" },
    };
  }
}

export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const env = serviceEnv();
  if (!env) return Response.json({ error: "not_configured" }, { status: 503 });

  const headers = { apikey: env.key, authorization: `Bearer ${env.key}` };
  const probes = await Promise.all([
    probe("auth", `${env.url}/auth/v1/health`, { headers }),
    probe("api", `${env.url}/rest/v1/plan_limits?select=plan&limit=1`, { headers }),
    probe("storage", `${env.url}/storage/v1/bucket`, { headers }),
  ]);

  const supabase = createServiceClient();
  const insert = await supabase.from("health_checks").insert(probes);
  const db = await supabase.rpc("record_db_health");
  const recorded = !insert.error && !db.error;
  const worst = probes.some((p) => p.status === "down") || !recorded
    ? "down"
    : probes.some((p) => p.status === "degraded") ? "degraded" : "ok";

  return Response.json(
    { status: worst, checks: probes.map(({ component, status, latency_ms }) => ({ component, status, latency_ms })), recorded },
    { status: worst === "down" ? 503 : 200, headers: { "cache-control": "no-store" } },
  );
}
