/**
 * Publications côté serveur (ADR 0013).
 *
 * Le droit de voir une publication est TOUJOURS vérifié avec le client de l'utilisateur
 * (ou anonyme) : si la politique RLS ne renvoie pas la ligne, on répond 404.
 * Seulement ensuite, le fichier du bucket privé est lu avec la clé de service.
 */
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { PUBLIC_MIN_COMPLETENESS } from "@/lib/publications/completeness";

export const PUBLICATION_BUCKET = "publications";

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
  return `org/${orgId}/publications/${id}/report.pdf`;
}

/** Utilisateur connecté avec un vrai compte (pas une session anonyme d'enquêteur), ou null. */
export async function signedInUser() {
  if (!isSupabaseConfigured()) return null;
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  return user && !user.is_anonymous ? user : null;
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
    .select("id, org_id, title, visibility, access, status, published_at")
    .eq("id", checkId(id))
    .eq("status", "published")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new PublicationError("not_found", 404);
  return { ...(data as Omit<PublicationMeta, "storage_path">), storage_path: storagePath(data.org_id, data.id) };
}

export const MAX_REPORT_BYTES = 20 * 1024 * 1024;

export async function downloadFile(path: string): Promise<Blob> {
  const { data, error } = await createServiceClient().storage.from(PUBLICATION_BUCKET).download(path);
  if (error || !data) throw new PublicationError("file_missing", 404);
  return data;
}

/** Un vrai PDF : signature « %PDF- » dans le premier kilo-octet (norme ISO 32000). */
export async function isPdf(file: Blob) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text.includes("%PDF-");
}

/** Nom de fichier lisible tiré du titre. */
export function fileSlug(title: string) {
  return (
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60)
      .toLowerCase() || "rapport"
  );
}

/** Mesures de la base derrière le rapport, déclarées par l'application au moment de publier. */
export type DeclaredDataset = { rows: number; columns: number; completeness: number };

export function parseDeclared(body: unknown): DeclaredDataset {
  const value = (body ?? {}) as Record<string, unknown>;
  const int = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 1e12 ? n : null);
  const rows = int(value.rows);
  const columns = int(value.columns);
  const completeness =
    typeof value.completeness === "number" && value.completeness >= 0 && value.completeness <= 100
      ? Math.round(value.completeness * 100) / 100
      : null;
  if (rows === null || columns === null || completeness === null) throw new PublicationError("bad_request", 400);
  return { rows, columns, completeness };
}

/**
 * Publication d'un brouillon : l'auteur seul (RLS), rapport PDF vérifié (signature, taille),
 * règle des 90 % pour le public (complétude de la base mesurée par l'application),
 * puis écriture par la clé de service.
 */
export async function publishDraft(id: string, declared: DeclaredDataset) {
  requireCloud();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new PublicationError("unauthorized", 401);

  const { data: draft, error } = await supabase
    .from("publications")
    .select("id, org_id, visibility, status, created_by")
    .eq("id", checkId(id))
    .maybeSingle();
  if (error) throw error;
  if (!draft || draft.created_by !== user.id) throw new PublicationError("not_found", 404);
  if (draft.status !== "draft") throw new PublicationError("not_draft", 409);

  const path = storagePath(draft.org_id, draft.id);
  try {
    return await finishPublish(supabase, draft, path, declared);
  } catch (error) {
    // Refus (complétude, fichier qui n'est pas un PDF…) : on ne laisse ni fichier ni brouillon orphelin.
    if (error instanceof PublicationError && error.status !== 409) {
      const service = createServiceClient();
      await service.storage.from(PUBLICATION_BUCKET).remove([path]);
      await service.from("publications").delete().eq("id", draft.id).eq("status", "draft");
    }
    throw error;
  }
}

type Draft = { id: string; org_id: string; visibility: string };

async function finishPublish(
  supabase: Awaited<ReturnType<typeof createClient>>,
  draft: Draft,
  path: string,
  declared: DeclaredDataset,
) {
  const file = await downloadFile(path);
  if (file.size > MAX_REPORT_BYTES) throw new PublicationError("too_large", 422);
  if (!(await isPdf(file))) throw new PublicationError("not_pdf", 422);
  if (draft.visibility === "public" && declared.completeness < PUBLIC_MIN_COMPLETENESS) {
    throw new PublicationError("completeness_too_low", 422, {
      completeness: declared.completeness,
      required: PUBLIC_MIN_COMPLETENESS,
    });
  }
  const { data: published, error: updateError } = await createServiceClient()
    .from("publications")
    .update({
      status: "published",
      published_at: new Date().toISOString(),
      completeness: declared.completeness,
      row_count: declared.rows,
      column_count: declared.columns,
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
    p_payload: { visibility: published.visibility, access: published.access, completeness: declared.completeness },
  });
  return published;
}
