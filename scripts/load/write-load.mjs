#!/usr/bin/env node
/**
 * Charge en écriture de la collecte (ADR 0033) — Supabase LOCAL uniquement.
 *
 * Simule des téléphones d'enquêteurs qui envoient des fiches par lots à
 * `receive_submissions`, par HTTP comme en vrai (passerelle + PostgREST + JWT), à un débit
 * fixe (modèle ouvert : les envois partent à l'heure même si le serveur ralentit). Mesure
 * la latence (p50, p95, p99), les refus et le débit tenu ; en option, un chercheur relit
 * la couverture et la synthèse en même temps.
 *
 *   node scripts/load/write-load.mjs --rate 300 --batch 10 --seconds 60 --agents 400 --readers 2
 *
 * Préparation : une enquête publiée et ses personnes de terrain (voir docs/CAMPAGNE.md).
 * Sessions créées directement en base et JWT signés avec la clé de test PUBLIQUE de
 * Supabase CLI : le script refuse toute adresse qui n'est pas locale.
 */
import { createHmac, createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((part) => part.trim().split(/\s+/))
    .map(([key, value]) => [key, value ?? "1"]),
);
const RATE = Number(args.rate ?? 300); // fiches par seconde
const BATCH = Number(args.batch ?? 10); // fiches par envoi
const SECONDS = Number(args.seconds ?? 60);
const AGENTS = Number(args.agents ?? 400);
const READERS = Number(args.readers ?? 0);
const SURVEY = args.survey ?? "49000000-0000-4000-8000-000000000001";
const OWNER = args.owner ?? "b9000000-0000-4000-8000-000000000001";
const URL_BASE = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const DB = process.env.E2E_DB_URL ?? "postgresql://postgres@127.0.0.1:54322/postgres";
// Clé de test publique de Supabase CLI (scripts/supabase-native/start.sh) : jamais une vraie clé.
const JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";

const host = new URL(URL_BASE).hostname;
if (!["127.0.0.1", "localhost", "::1"].includes(host) || !/127\.0\.0\.1|localhost/.test(DB)) {
  console.error("Refusé : ce test de charge ne vise que la pile Supabase locale.");
  process.exit(1);
}
if (!KEY) {
  console.error("Clé publique absente : chargez .supabase-native/env.local.");
  process.exit(1);
}

// Requête par l'entrée standard : la préparation de milliers de sessions dépasse la taille d'un argument.
const sql = (query) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1"], { input: query, encoding: "utf8" }).trim();
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function jwt(payload) {
  const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}`;
  return `${head}.${createHmac("sha256", JWT_SECRET).update(head).digest("base64url")}`;
}

// ---------------------------------------------------------------- préparation
const surveyRow = sql(
  `select project_id || '|' || coalesce((select max(version) from public.survey_versions where survey_id = s.id), 0) from public.surveys s where id = '${SURVEY}'`,
);
if (!surveyRow) throw new Error(`Enquête ${SURVEY} introuvable`);
const [project, version] = surveyRow.split("|");
const agents = sql(`select a.id from public.field_agents a join public.survey_assignments sa on sa.agent_id = a.id
                    where sa.survey_id = '${SURVEY}' and a.revoked_at is null order by a.id limit ${AGENTS}`)
  .split("\n")
  .filter(Boolean);
if (!agents.length) throw new Error("Aucune personne de terrain sur l'enquête");
const zones = sql(
  `select z.id from public.geo_zones z where z.project_id = '${project}' and not exists (select 1 from public.geo_zones c where c.parent_id = z.id) limit 5000`,
)
  .split("\n")
  .filter(Boolean);
// Une session anonyme par téléphone simulé (comme claim_field_access), en un seul appel.
const sessions = agents.map((agent, index) => ({ agent, user: `c${String(index).padStart(7, "0")}-0000-4000-8000-${agent.slice(-12)}` }));
sql(`insert into auth.users (id, is_anonymous, aud, role) values ${sessions.map((s) => `('${s.user}', true, 'authenticated', 'authenticated')`).join(",")} on conflict do nothing;
     insert into public.field_agent_sessions (user_id, agent_id) values ${sessions.map((s) => `('${s.user}', '${s.agent}')`).join(",")}
     on conflict (user_id) do update set agent_id = excluded.agent_id;
     update public.field_agents set send_window_start = null, send_window_count = 0 where id in (${agents.map((a) => `'${a}'`).join(",")});`);
const exp = Math.floor(Date.now() / 1000) + 3600;
for (const session of sessions) {
  session.token = jwt({ sub: session.user, role: "authenticated", aud: "authenticated", is_anonymous: true, exp, iss: `${URL_BASE}/auth/v1` });
  session.zone = zones.length ? zones[Math.floor(Math.random() * zones.length)] : null;
}
const ownerToken = jwt({ sub: OWNER, role: "authenticated", aud: "authenticated", exp });

function element(session) {
  const id = randomUUID();
  const answers = {
    chef: `Chef ${Math.floor(Math.random() * 1000)}`,
    taille: 1 + Math.floor(Math.random() * 9),
    gps: { lat: -4.3 - Math.random() / 10, lng: 15.3 + Math.random() / 10 },
  };
  if (session.zone) answers._zone = session.zone;
  // Même forme canonique que le téléphone (clés triées) : l'empreinte est recalculée par la base.
  const payload = JSON.stringify({
    answers: Object.fromEntries(Object.entries(answers).sort()),
    completedAt: new Date().toISOString(),
    id,
    startedAt: new Date(Date.now() - 600_000).toISOString(),
    surveyId: SURVEY,
    version: Number(version),
  });
  return { payload, checksum: createHash("sha256").update(payload).digest("hex") };
}

// ---------------------------------------------------------------- charge
const before = Number(sql(`select coalesce(sum(received), 0) from public.submission_stats where survey_id = '${SURVEY}'`));
const latencies = [];
const readLatencies = [];
const statuses = new Map();
const acks = new Map();
let inFlight = 0;
let maxInFlight = 0;
let next = 0;

async function send() {
  const session = sessions[next++ % sessions.length];
  const body = JSON.stringify({ p_batch: Array.from({ length: BATCH }, () => element(session)) });
  const started = performance.now();
  inFlight += 1;
  maxInFlight = Math.max(maxInFlight, inFlight);
  try {
    const response = await fetch(`${URL_BASE}/rest/v1/rpc/receive_submissions`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body,
    });
    const data = await response.json().catch(() => null);
    statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    if (Array.isArray(data)) for (const ack of data) acks.set(ack.status, (acks.get(ack.status) ?? 0) + 1);
  } catch (error) {
    statuses.set(`erreur ${error.cause?.code ?? error.message}`, (statuses.get(`erreur ${error.cause?.code ?? error.message}`) ?? 0) + 1);
  } finally {
    inFlight -= 1;
    latencies.push(performance.now() - started);
  }
}

async function read(stop) {
  while (!stop.done) {
    for (const [fn, body] of [
      ["survey_submission_summary", { p_survey: SURVEY }],
      ["zone_coverage", { p_survey: SURVEY, p_parent: null }],
    ]) {
      const started = performance.now();
      const response = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: KEY, Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      await response.arrayBuffer();
      readLatencies.push({ fn, ms: performance.now() - started, status: response.status });
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
};

console.log(`Charge : ${RATE} fiches/s en lots de ${BATCH}, ${SECONDS} s, ${sessions.length} téléphones, ${READERS} lecteur(s), ${zones.length} zones.`);
const stop = { done: false };
const readers = Array.from({ length: READERS }, () => read(stop));
const interval = (1000 * BATCH) / RATE;
const pending = [];
const t0 = performance.now();
const total = Math.round((RATE * SECONDS) / BATCH);
for (let index = 0; index < total; index += 1) {
  const due = t0 + index * interval;
  const wait = due - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  pending.push(send());
}
await Promise.all(pending);
const elapsed = (performance.now() - t0) / 1000;
stop.done = true;
await Promise.all(readers);

const after = Number(sql(`select coalesce(sum(received), 0) from public.submission_stats where survey_id = '${SURVEY}'`));
const stored = after - before;
const fmt = (ms) => `${ms.toFixed(0)} ms`;
console.log(`Envois : ${latencies.length} lots en ${elapsed.toFixed(1)} s — ${(stored / elapsed).toFixed(0)} fiches/s enregistrées (${stored} fiches)`);
console.log(
  `Latence d'un lot : p50 ${fmt(quantile(latencies, 0.5))} · p95 ${fmt(quantile(latencies, 0.95))} · p99 ${fmt(quantile(latencies, 0.99))} · max ${fmt(Math.max(...latencies))} · ${maxInFlight} en vol au plus`,
);
console.log(`Réponses HTTP : ${[...statuses].map(([k, v]) => `${k} × ${v}`).join(", ")}`);
console.log(`Accusés : ${[...acks].map(([k, v]) => `${k} × ${v}`).join(", ")}`);
for (const fn of ["survey_submission_summary", "zone_coverage"]) {
  const values = readLatencies.filter((item) => item.fn === fn).map((item) => item.ms);
  if (values.length)
    console.log(
      `Lecture ${fn} pendant la charge : p50 ${fmt(quantile(values, 0.5))} · p95 ${fmt(quantile(values, 0.95))} · max ${fmt(Math.max(...values))} (${values.length} lectures)`,
    );
}
const total_ = sql(`select count(*) from public.submissions`);
console.log(`Fiches en base : ${Number(total_).toLocaleString("fr-FR")}`);
