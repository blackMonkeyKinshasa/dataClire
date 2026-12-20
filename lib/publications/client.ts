"use client";

import { datasetColumns, rowsForExport } from "@/lib/engine/dataset-export";
import { cellOf, getColumn } from "@/lib/engine/table";
import type { CloudOrg } from "@/lib/cloud/projects";
import {
  computeCompleteness,
  type CompletenessResult,
  type PublishedVariable,
  PUBLIC_MIN_COMPLETENESS,
} from "@/lib/publications/completeness";
import { createClient } from "@/lib/supabase/client";
import type { Project } from "@/types";

/**
 * Publications côté navigateur (ADR 0013).
 * Une publication = le rapport final en PDF (jamais de tableau CSV ou Excel).
 * Publier = brouillon (RLS : researcher et plus) → dépôt du PDF →
 * `POST /api/publications/{id}/publish`, qui vérifie le fichier et décide.
 * Les utilisateurs connectés qui peuvent lire la publication la commentent.
 */

export type PublicationVisibility = "internal" | "public";
export type PublicationAccess = "read" | "read_download";

export type PublicationSummary = {
  id: string;
  org_id: string;
  publisher: string;
  /** L'organisation éditrice est vérifiée par l'équipe DataClira (recopié par la base). */
  publisher_verified: boolean;
  title: string;
  summary: string;
  authors: string;
  discipline: string | null;
  visibility: PublicationVisibility;
  access: PublicationAccess;
  status: "draft" | "published" | "withdrawn";
  row_count: number | null;
  column_count: number | null;
  completeness: number | null;
  published_at: string | null;
  created_at: string;
  created_by?: string | null;
};

export type PublicationDetail = PublicationSummary;

const SUMMARY_COLUMNS =
  "id, org_id, publisher, publisher_verified, title, summary, authors, discipline, visibility, access, status, row_count, column_count, completeness, published_at, created_at";

/** Variables de la base propre (pour la complétude : codes manquants du dictionnaire). */
function publishedCodebook(project: Project): PublishedVariable[] {
  const kept = new Set(datasetColumns(project));
  return project.codebook
    .filter((variable) => kept.has(variable.name))
    .map((variable) => ({
      name: variable.name,
      label: variable.label,
      type: variable.type,
      missingValues: variable.missingValues.map((value) => String(value)),
    }));
}

/** Complétude de la base nettoyée, telle qu'elle sera publiée (avant envoi). */
export function projectCompleteness(project: Project): CompletenessResult {
  const columns = datasetColumns(project);
  const indices = rowsForExport(project, "treated");
  const cols = columns.map((name) => getColumn(project.clean.table, name));
  const missing = Object.fromEntries(publishedCodebook(project).map((v) => [v.name, v.missingValues]));
  return computeCompleteness(
    columns,
    indices.length,
    (r, c) => {
      const column = cols[c];
      return column ? cellOf(column, indices[r]) : null;
    },
    missing,
  );
}

export class PublishError extends Error {
  constructor(
    public readonly code: string,
    public readonly details?: { completeness?: number; required?: number },
  ) {
    super(code);
  }
}

export const MAX_REPORT_BYTES = 20 * 1024 * 1024;

/** Vérification avant envoi : un vrai PDF (signature « %PDF- »), 20 Mo au plus. */
export async function checkReportFile(file: File): Promise<"ok" | "not_pdf" | "too_large" | "empty"> {
  if (!file.size) return "empty";
  if (file.size > MAX_REPORT_BYTES) return "too_large";
  const head = new TextDecoder("latin1").decode(await file.slice(0, 1024).arrayBuffer());
  return head.includes("%PDF-") ? "ok" : "not_pdf";
}

export async function publishProject(
  project: Project,
  org: CloudOrg,
  report: File,
  form: { title: string; summary: string; authors: string; visibility: PublicationVisibility },
) {
  const check = await checkReportFile(report);
  if (check !== "ok") throw new PublishError(check === "empty" ? "not_pdf" : check);
  const completeness = projectCompleteness(project);
  if (form.visibility === "public" && completeness.overall < PUBLIC_MIN_COMPLETENESS) {
    throw new PublishError("completeness_too_low", { completeness: completeness.overall, required: PUBLIC_MIN_COMPLETENESS });
  }

  const supabase = createClient();
  const id = crypto.randomUUID();
  const { error } = await supabase.from("publications").insert({
    id,
    org_id: org.id,
    title: form.title.trim().slice(0, 200),
    summary: form.summary.slice(0, 5000),
    authors: form.authors.slice(0, 500),
    discipline: project.discipline.slice(0, 100) || null,
    visibility: form.visibility,
    access: "read_download",
  });
  if (error) throw new PublishError("insert_failed");

  const upload = await supabase.storage
    .from("publications")
    .upload(`org/${org.id}/publications/${id}/report.pdf`, report, { contentType: "application/pdf", upsert: false });
  if (upload.error) {
    await supabase.from("publications").delete().eq("id", id);
    throw new PublishError("upload_failed");
  }

  const response = await fetch(`/api/publications/${id}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows: completeness.rows, columns: completeness.columns, completeness: completeness.overall }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    details?: { completeness?: number; required?: number };
  };
  if (!response.ok) {
    // Brouillon refusé : le serveur a déjà retiré le fichier et le brouillon.
    throw new PublishError(body.error ?? "publish_failed", body.details);
  }
  return id;
}

/** Publications visibles par l'appelant (RLS : publiques, internes de ses équipes, les siennes). */
export async function listPublications(): Promise<PublicationSummary[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("publications")
    .select(SUMMARY_COLUMNS)
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as PublicationSummary[];
}

/** Dernières publications grand public, pour la page d'accueil (lisibles sans compte). */
export async function latestPublicPublications(limit = 3): Promise<PublicationSummary[]> {
  const { data, error } = await createClient()
    .from("publications")
    .select(SUMMARY_COLUMNS)
    .eq("status", "published")
    .eq("visibility", "public")
    .order("published_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as PublicationSummary[];
}

export async function listMyPublications(userId: string): Promise<PublicationSummary[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("publications")
    .select(`${SUMMARY_COLUMNS}, created_by`)
    .eq("created_by", userId)
    .neq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as PublicationSummary[];
}

export async function getPublication(id: string): Promise<PublicationDetail | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("publications")
    .select(SUMMARY_COLUMNS)
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle();
  if (error) throw error;
  return (data as PublicationDetail | null) ?? null;
}

export async function withdrawPublication(id: string) {
  const { error } = await createClient().rpc("withdraw_publication", { p_publication: id });
  if (error) throw error;
}

export function reportUrl(id: string, download = false) {
  return `/api/publications/${id}/report${download ? "?download=1" : ""}`;
}

// ---------------------------------------------------------------------------
// Commentaires (utilisateurs connectés qui peuvent lire la publication)
// ---------------------------------------------------------------------------

export type PublicationComment = {
  id: string;
  publication_id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
  /** Commentaire auquel on répond (null : commentaire de premier niveau). */
  parent_id: string | null;
  /** Écrit par l'auteur de la publication (badge « Auteur »), calculé par la base. */
  from_publisher: boolean;
};

const COMMENT_COLUMNS = "id, publication_id, author_id, author_name, body, created_at, parent_id, from_publisher";

export const MAX_COMMENT = 2000;

export async function listComments(publicationId: string): Promise<PublicationComment[]> {
  const { data, error } = await createClient()
    .from("publication_comments")
    .select(COMMENT_COLUMNS)
    .eq("publication_id", publicationId)
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) throw error;
  return (data ?? []) as PublicationComment[];
}

export async function addComment(publicationId: string, body: string, parentId?: string): Promise<PublicationComment> {
  const { data, error } = await createClient()
    .from("publication_comments")
    .insert({ publication_id: publicationId, body: body.trim().slice(0, MAX_COMMENT), ...(parentId ? { parent_id: parentId } : {}) })
    .select(COMMENT_COLUMNS)
    .single();
  if (error) throw new PublishError(error.message.startsWith("rate_limited") ? "rate_limited" : "comment_failed");
  return data as PublicationComment;
}

export async function deleteComment(id: string) {
  const { data, error } = await createClient().from("publication_comments").delete().eq("id", id).select("id");
  if (error || !data?.length) throw new PublishError("comment_failed");
}

/** L'appelant peut-il retirer les commentaires des autres (auteur de la publication, admin) ? */
export async function canModerate(publicationId: string) {
  const { data } = await createClient().rpc("can_moderate_publication", { p_publication: publicationId });
  return data === true;
}
