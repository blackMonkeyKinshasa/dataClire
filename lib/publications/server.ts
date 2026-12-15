/**
 * Publications côté serveur (ADR 0013).
 *
 * Le droit de voir une publication est TOUJOURS vérifié avec le client de l'utilisateur
 * (ou anonyme) : si la politique RLS ne renvoie pas la ligne, on répond 404.
 * Seulement ensuite, le fichier du bucket privé est lu avec la clé de service.
 */
import Papa from "papaparse";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  computeCompleteness,
  missingByColumn,
  PUBLIC_MIN_COMPLETENESS,
  type PublishedVariable,
} from "@/lib/publications/completeness";

export const PUBLICATION_BUCKET = "publications";
export const MAX_PAGE = 200;

export class PublicationError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(code);
  }
}

export const NO_STORE = {
  "Cache-Control": "no-store, private, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: NO_STORE });
}

export function handle(error: unknown) {
  if (error instanceof PublicationError) {
    return json({ error: error.code, ...(error.details ? { details: error.details } : {}) }, error.status);
  }
  console.error("DataClira publications :", error);
  return json({ error: "server_error" }, 500);
}

/** Requêtes qui modifient : seulement depuis les pages de l'application. */
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Sans Supabase configuré (mode local seul), il n'y a pas de publications. */
export function requireCloud() {
  if (!isSupabaseConfigured()) throw new PublicationError("unavailable", 503);
}

export function storagePath(orgId: string, id: string) {
  return `org/${orgId}/publications/${id}/data.csv`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function checkId(id: string) {
  if (!UUID.test(id)) throw new PublicationError("not_found", 404);
  return id;
}

export type PublicationMeta = {
  id: string;
  org_id: string;
  title: string;
  visibility: "internal" | "public";
  access: "read" | "read_download";
  status: "draft" | "published" | "withdrawn";
  codebook: PublishedVariable[];
  storage_path: string | null;
  published_at: string | null;
};

/**
 * Publication visible par l'appelant (RLS) et publiée. `storage_path` n'est pas lisible
 * par le rôle anonyme : on le reconstruit à partir de l'organisation et de l'identifiant.
 */
export async function visiblePublication(id: string): Promise<PublicationMeta> {
  requireCloud();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("publications")
    .select("id, org_id, title, visibility, access, status, codebook, published_at")
    .eq("id", checkId(id))
    .eq("status", "published")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new PublicationError("not_found", 404);
  return { ...(data as Omit<PublicationMeta, "storage_path">), storage_path: storagePath(data.org_id, data.id) };
}

export type ParsedPublication = { columns: string[]; rows: string[][]; bytes: number };

/* Petit cache mémoire (par instance) des fichiers déjà lus : clé = id + date de publication. */
const CACHE_LIMIT = 8;
const cache = new Map<string, ParsedPublication>();

export async function downloadFile(path: string): Promise<Blob> {
  const { data, error } = await createServiceClient().storage.from(PUBLICATION_BUCKET).download(path);
  if (error || !data) throw new PublicationError("file_missing", 404);
  return data;
}

export function parseCsv(text: string): ParsedPublication {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  const [header = [], ...rows] = parsed.data;
  const columns = header.map((name) => String(name).trim());
  if (!columns.length || columns.some((name) => !name)) throw new PublicationError("bad_file", 422);
  if (new Set(columns).size !== columns.length) throw new PublicationError("bad_file", 422);
  const width = columns.length;
  const normalized = rows.map((row) => {
    const out = new Array<string>(width);
    for (let c = 0; c < width; c += 1) out[c] = row[c] ?? "";
    return out;
  });
  return { columns, rows: normalized, bytes: text.length };
}

export async function loadParsed(meta: PublicationMeta): Promise<ParsedPublication> {
  const key = `${meta.id}:${meta.published_at}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const parsed = parseCsv(await (await downloadFile(meta.storage_path!)).text());
  cache.set(key, parsed);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return parsed;
}

/**
 * Publication d'un brouillon : l'auteur seul (RLS), complétude recalculée sur le fichier
 * déposé, règle des 90 % pour le public, puis écriture par la clé de service.
 */
export async function publishDraft(id: string) {
  requireCloud();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new PublicationError("unauthorized", 401);

  const { data: draft, error } = await supabase
    .from("publications")
    .select("id, org_id, visibility, status, codebook, created_by")
    .eq("id", checkId(id))
    .maybeSingle();
  if (error) throw error;
  if (!draft || draft.created_by !== user.id) throw new PublicationError("not_found", 404);
  if (draft.status !== "draft") throw new PublicationError("not_draft", 409);

  const path = storagePath(draft.org_id, draft.id);
  try {
    return await finishPublish(supabase, draft, path);
  } catch (error) {
    // Refus (complétude, fichier illisible…) : on ne laisse ni fichier ni brouillon orphelin.
    if (error instanceof PublicationError && error.status !== 409) {
      const service = createServiceClient();
      await service.storage.from(PUBLICATION_BUCKET).remove([path]);
      await service.from("publications").delete().eq("id", draft.id).eq("status", "draft");
    }
    throw error;
  }
}

type Draft = { id: string; org_id: string; visibility: string; codebook: unknown };

async function finishPublish(supabase: Awaited<ReturnType<typeof createClient>>, draft: Draft, path: string) {
  const parsed = parseCsv(await (await downloadFile(path)).text());
  const codebook = (Array.isArray(draft.codebook) ? draft.codebook : []) as PublishedVariable[];
  const result = computeCompleteness(
    parsed.columns,
    parsed.rows.length,
    (r, c) => parsed.rows[r][c],
    missingByColumn(codebook),
  );
  if (!result.rows) throw new PublicationError("empty_dataset", 422);
  if (draft.visibility === "public" && result.overall < PUBLIC_MIN_COMPLETENESS) {
    throw new PublicationError("completeness_too_low", 422, {
      completeness: result.overall,
      required: PUBLIC_MIN_COMPLETENESS,
    });
  }

  const { data: published, error: updateError } = await createServiceClient()
    .from("publications")
    .update({
      status: "published",
      published_at: new Date().toISOString(),
      completeness: result.overall,
      column_completeness: result.byColumn,
      row_count: result.rows,
      column_count: result.columns,
      storage_path: path,
    })
    .eq("id", draft.id)
    .eq("status", "draft")
    .select("id, status, completeness, visibility, access, published_at")
    .maybeSingle();
  if (updateError) throw updateError;
  if (!published) throw new PublicationError("not_draft", 409);

  // Journal d'audit au nom de l'auteur (log_audit vérifie son appartenance).
  await supabase.rpc("log_audit", {
    p_org: draft.org_id,
    p_action: "publication.published",
    p_entity: "publication",
    p_entity_id: draft.id,
    p_payload: { visibility: published.visibility, access: published.access, completeness: result.overall },
  });
  return published;
}
