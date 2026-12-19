/**
 * Relais KoboToolbox / ODK Central (côté serveur Next.js).
 *
 * Les serveurs Kobo et ODK refusent souvent les appels directs d'un navigateur
 * (CORS) : le relais transmet la requête et renvoie les soumissions, sans rien
 * enregistrer ni journaliser (ni données, ni jeton, ni mot de passe).
 *
 * Protection : seules des adresses publiques en HTTPS sont jointes (pas de
 * localhost ni de réseau interne), sauf si DATACLIRA_CONNECTOR_ALLOW_PRIVATE=1
 * (serveur ODK installé sur le réseau local d'un projet, tests). L'adresse est
 * vérifiée à la saisie (checkServer) puis à chaque connexion (guarded-fetch.ts).
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "@/lib/connectors/address";
import { koboContentToSheets, workbookToSheets, type FormSheet } from "@/lib/connectors/form-definition";
import { BlockedAddressError, guardedFetch } from "@/lib/connectors/guarded-fetch";
import {
  submissionsToMatrix,
  type ConnectorMatrix,
  type ConnectorProvider,
  type SubmissionRecord,
} from "@/lib/connectors/records";

export type ConnectorErrorCode =
  | "bad_request"
  | "invalid_server"
  | "blocked_server"
  | "auth"
  | "not_found"
  | "timeout"
  | "network"
  | "upstream"
  | "no_xlsform";

export class ConnectorError extends Error {
  constructor(
    readonly code: ConnectorErrorCode,
    readonly status = 502,
  ) {
    super(code);
  }
}

export interface ConnectorForm {
  id: string;
  name: string;
  submissions: number | null;
}

export interface ConnectorCredentials {
  /** Jeton d'API KoboToolbox. */
  token?: string;
  /** Compte ODK Central. */
  email?: string;
  password?: string;
}

export interface ConnectorData extends ConnectorMatrix {
  total: number;
  truncated: boolean;
}

type FetchLike = typeof fetch;

const TIMEOUT_MS = 45_000;
/** Fichier XLSForm ODK : 10 Mo au plus. */
const MAX_FORM_BYTES = 10 * 1024 * 1024;
export const MAX_CONNECTOR_ROWS = 500_000;

// ---------------------------------------------------------------------------
// Adresse du serveur
// ---------------------------------------------------------------------------

export { isPrivateAddress };

export function allowPrivateServers() {
  return process.env.DATACLIRA_CONNECTOR_ALLOW_PRIVATE === "1";
}

/** Valide l'adresse saisie et renvoie son origine (« https://kf.kobotoolbox.org »). */
export async function checkServer(raw: string, allowPrivate = allowPrivateServers()): Promise<string> {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new ConnectorError("invalid_server", 400);
  }
  if (url.username || url.password) throw new ConnectorError("invalid_server", 400);
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) {
    throw new ConnectorError("invalid_server", 400);
  }
  if (allowPrivate) return url.origin;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new ConnectorError("blocked_server", 400);
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new ConnectorError("blocked_server", 400);
    return url.origin;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new ConnectorError("network", 502);
  }
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new ConnectorError("blocked_server", 400);
  }
  return url.origin;
}

// ---------------------------------------------------------------------------
// Appels HTTP
// ---------------------------------------------------------------------------

async function getJson(fetchImpl: FetchLike, url: string, headers: Record<string, string>): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: "application/json", ...headers },
      // Une redirection pourrait mener vers une adresse interne : refusée.
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof BlockedAddressError) throw new ConnectorError("blocked_server", 400);
    const name = error instanceof Error ? error.name : "";
    throw new ConnectorError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network", 504);
  }
  if (response.status === 401 || response.status === 403) throw new ConnectorError("auth", 401);
  if (response.status === 404) throw new ConnectorError("not_found", 404);
  if (!response.ok) throw new ConnectorError("upstream", 502);
  try {
    return await response.json();
  } catch {
    throw new ConnectorError("upstream", 502);
  }
}

/** Fichier binaire (XLSForm) ; `null` si absent (404), plafonné à MAX_FORM_BYTES. */
async function getBinary(fetchImpl: FetchLike, url: string, headers: Record<string, string>): Promise<Uint8Array | null> {
  let response: Response;
  try {
    response = await fetchImpl(url, { headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof BlockedAddressError) throw new ConnectorError("blocked_server", 400);
    const name = error instanceof Error ? error.name : "";
    throw new ConnectorError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network", 504);
  }
  if (response.status === 401 || response.status === 403) throw new ConnectorError("auth", 401);
  if (response.status === 404) return null;
  if (!response.ok || !response.body) throw new ConnectorError("upstream", 502);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_FORM_BYTES) throw new ConnectorError("upstream", 502);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_FORM_BYTES) {
      await reader.cancel();
      throw new ConnectorError("upstream", 502);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// ---------------------------------------------------------------------------
// KoboToolbox (API v2)
// ---------------------------------------------------------------------------

function koboHeaders(credentials: ConnectorCredentials) {
  if (!credentials.token?.trim()) throw new ConnectorError("auth", 401);
  return { Authorization: `Token ${credentials.token.trim()}` };
}

async function koboForms(origin: string, credentials: ConnectorCredentials, fetchImpl: FetchLike) {
  const headers = koboHeaders(credentials);
  const forms: ConnectorForm[] = [];
  let next: string | null = `${origin}/api/v2/assets/?q=asset_type:survey&limit=200&format=json`;
  for (let page = 0; next && page < 20; page += 1) {
    const payload = asRecord(await getJson(fetchImpl, next, headers));
    for (const raw of asArray(payload.results)) {
      const asset = asRecord(raw);
      if (asset.asset_type !== undefined && asset.asset_type !== "survey") continue;
      if (typeof asset.uid !== "string") continue;
      if (asset.has_deployment === false) continue;
      const count = asset.deployment__submission_count;
      forms.push({
        id: asset.uid,
        name: typeof asset.name === "string" && asset.name ? asset.name : asset.uid,
        submissions: typeof count === "number" ? count : null,
      });
    }
    // On ne suit que les pages du même serveur.
    next = typeof payload.next === "string" && payload.next.startsWith(origin) ? payload.next : null;
  }
  return forms;
}

async function koboData(
  origin: string,
  credentials: ConnectorCredentials,
  formId: string,
  maxRows: number,
  fetchImpl: FetchLike,
) {
  if (!/^[A-Za-z0-9]+$/.test(formId)) throw new ConnectorError("bad_request", 400);
  const headers = koboHeaders(credentials);
  const records: SubmissionRecord[] = [];
  let total = 0;
  const pageSize = 5000;
  for (let start = 0; records.length < maxRows; start += pageSize) {
    const limit = Math.min(pageSize, maxRows - records.length);
    const payload = asRecord(
      await getJson(fetchImpl, `${origin}/api/v2/assets/${formId}/data/?format=json&start=${start}&limit=${limit}`, headers),
    );
    const results = asArray(payload.results).map(asRecord);
    total = typeof payload.count === "number" ? payload.count : Math.max(total, start + results.length);
    records.push(...results);
    if (!results.length || !payload.next) break;
  }
  return { records, total };
}

// ---------------------------------------------------------------------------
// ODK Central (API REST + OData)
// ---------------------------------------------------------------------------

function odkHeaders(credentials: ConnectorCredentials) {
  const email = credentials.email?.trim();
  if (!email || !credentials.password) throw new ConnectorError("auth", 401);
  return { Authorization: `Basic ${Buffer.from(`${email}:${credentials.password}`).toString("base64")}` };
}

async function odkForms(origin: string, credentials: ConnectorCredentials, fetchImpl: FetchLike) {
  const headers = odkHeaders(credentials);
  const projects = asArray(await getJson(fetchImpl, `${origin}/v1/projects`, headers)).map(asRecord);
  const forms: ConnectorForm[] = [];
  for (const project of projects.slice(0, 100)) {
    if (typeof project.id !== "number") continue;
    const list = asArray(
      await getJson(fetchImpl, `${origin}/v1/projects/${project.id}/forms`, { ...headers, "X-Extended-Metadata": "true" }),
    ).map(asRecord);
    for (const form of list) {
      if (typeof form.xmlFormId !== "string") continue;
      const projectName = typeof project.name === "string" ? project.name : `Projet ${project.id}`;
      const formName = typeof form.name === "string" && form.name ? form.name : form.xmlFormId;
      forms.push({
        id: `${project.id}:${form.xmlFormId}`,
        name: `${projectName} — ${formName}`,
        submissions: typeof form.submissions === "number" ? form.submissions : null,
      });
    }
  }
  return forms;
}

async function odkData(
  origin: string,
  credentials: ConnectorCredentials,
  formId: string,
  maxRows: number,
  fetchImpl: FetchLike,
) {
  const match = /^(\d+):(.+)$/.exec(formId);
  if (!match) throw new ConnectorError("bad_request", 400);
  const headers = odkHeaders(credentials);
  const base = `${origin}/v1/projects/${match[1]}/forms/${encodeURIComponent(match[2])}.svc/Submissions`;
  const records: SubmissionRecord[] = [];
  let total = 0;
  const pageSize = 5000;
  for (let skip = 0; records.length < maxRows; skip += pageSize) {
    const top = Math.min(pageSize, maxRows - records.length);
    const payload = asRecord(await getJson(fetchImpl, `${base}?$top=${top}&$skip=${skip}&$count=true`, headers));
    const results = asArray(payload.value).map(asRecord);
    const count = payload["@odata.count"];
    total = typeof count === "number" ? count : Math.max(total, skip + results.length);
    records.push(...results);
    if (results.length < top) break;
  }
  return { records, total };
}

// ---------------------------------------------------------------------------
// Définition du formulaire (questions, sans les réponses)
// ---------------------------------------------------------------------------

async function koboDefinition(origin: string, credentials: ConnectorCredentials, formId: string, fetchImpl: FetchLike) {
  if (!/^[A-Za-z0-9]+$/.test(formId)) throw new ConnectorError("bad_request", 400);
  const asset = asRecord(await getJson(fetchImpl, `${origin}/api/v2/assets/${formId}/?format=json`, koboHeaders(credentials)));
  return koboContentToSheets(asset.content);
}

/** ODK Central rend le XLSForm déposé (.xlsx ou .xls) ; un formulaire déposé en XML n'en a pas. */
async function odkDefinition(origin: string, credentials: ConnectorCredentials, formId: string, fetchImpl: FetchLike) {
  const match = /^(\d+):(.+)$/.exec(formId);
  if (!match) throw new ConnectorError("bad_request", 400);
  const headers = odkHeaders(credentials);
  const base = `${origin}/v1/projects/${match[1]}/forms/${encodeURIComponent(match[2])}`;
  for (const extension of ["xlsx", "xls"]) {
    const bytes = await getBinary(fetchImpl, `${base}.${extension}`, headers);
    if (!bytes) continue;
    try {
      return workbookToSheets(bytes);
    } catch {
      throw new ConnectorError("upstream", 502);
    }
  }
  throw new ConnectorError("no_xlsform", 404);
}

// ---------------------------------------------------------------------------
// Points d'entrée
// ---------------------------------------------------------------------------

export async function listForms(
  provider: ConnectorProvider,
  server: string,
  credentials: ConnectorCredentials,
  fetchImpl: FetchLike = guardedFetch(allowPrivateServers()),
): Promise<ConnectorForm[]> {
  const origin = await checkServer(server);
  return provider === "kobo"
    ? koboForms(origin, credentials, fetchImpl)
    : odkForms(origin, credentials, fetchImpl);
}

export async function fetchSubmissions(
  provider: ConnectorProvider,
  server: string,
  credentials: ConnectorCredentials,
  formId: string,
  maxRows: number,
  fetchImpl: FetchLike = guardedFetch(allowPrivateServers()),
): Promise<ConnectorData> {
  const origin = await checkServer(server);
  const limit = Math.max(1, Math.min(MAX_CONNECTOR_ROWS, Math.floor(maxRows) || MAX_CONNECTOR_ROWS));
  const { records, total } =
    provider === "kobo"
      ? await koboData(origin, credentials, formId, limit, fetchImpl)
      : await odkData(origin, credentials, formId, limit, fetchImpl);
  const matrix = submissionsToMatrix(records, provider);
  return { ...matrix, total: Math.max(total, records.length), truncated: total > records.length };
}

/** Questions d'un formulaire distant, en feuilles XLSForm `survey` / `choices`. */
export async function fetchFormDefinition(
  provider: ConnectorProvider,
  server: string,
  credentials: ConnectorCredentials,
  formId: string,
  fetchImpl: FetchLike = guardedFetch(allowPrivateServers()),
): Promise<FormSheet[]> {
  const origin = await checkServer(server);
  return provider === "kobo" ? koboDefinition(origin, credentials, formId, fetchImpl) : odkDefinition(origin, credentials, formId, fetchImpl);
}
