"use client";

import { datasetColumns, rowsForExport } from "@/lib/engine/dataset-export";
import { tableToCsvParts } from "@/lib/engine/parse";
import { cellOf, getColumn } from "@/lib/engine/table";
import type { CloudOrg } from "@/lib/cloud/projects";
import {
  computeCompleteness,
  type CompletenessResult,
  type PublishedVariable,
} from "@/lib/publications/completeness";
import { createClient } from "@/lib/supabase/client";
import type { Project } from "@/types";

/**
 * Publications côté navigateur (ADR 0013).
 * Publier = brouillon (RLS : researcher et plus) → dépôt du CSV de la base nettoyée →
 * `POST /api/publications/{id}/publish`, qui recalcule la complétude et décide.
 * Lire = pages de lignes demandées au serveur et gardées en mémoire seulement.
 */

export type PublicationVisibility = "internal" | "public";
export type PublicationAccess = "read" | "read_download";

export type PublicationSummary = {
  id: string;
  org_id: string;
  publisher: string;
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

export type PublicationDetail = PublicationSummary & {
  codebook: PublishedVariable[];
  column_completeness: Record<string, number> | null;
};

const SUMMARY_COLUMNS =
  "id, org_id, publisher, title, summary, authors, discipline, visibility, access, status, row_count, column_count, completeness, published_at, created_at";

/** Dictionnaire publié : seulement les colonnes de la base propre. */
export function publishedCodebook(project: Project): PublishedVariable[] {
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

export async function publishProject(
  project: Project,
  org: CloudOrg,
  form: { title: string; summary: string; authors: string; visibility: PublicationVisibility; access: PublicationAccess },
) {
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
    access: form.access,
    codebook: publishedCodebook(project),
  });
  if (error) throw new PublishError("insert_failed");

  const csv = new Blob(
    tableToCsvParts(project.clean.table, rowsForExport(project, "treated"), datasetColumns(project)),
    { type: "text/csv" },
  );
  const upload = await supabase.storage
    .from("publications")
    .upload(`org/${org.id}/publications/${id}/data.csv`, csv, { contentType: "text/csv", upsert: false });
  if (upload.error) {
    await supabase.from("publications").delete().eq("id", id);
    throw new PublishError(csv.size > 20 * 1024 * 1024 ? "too_large" : "upload_failed");
  }

  const response = await fetch(`/api/publications/${id}/publish`, { method: "POST" });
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
    .select(`${SUMMARY_COLUMNS}, codebook, column_completeness`)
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

export type RowsPage = { columns: string[]; total: number; offset: number; rows: string[][] };

export async function fetchRows(id: string, offset: number, limit: number, signal?: AbortSignal): Promise<RowsPage> {
  const response = await fetch(`/api/publications/${id}/rows?offset=${offset}&limit=${limit}`, {
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  if (!response.ok) throw new PublishError(response.status === 404 ? "not_found" : "rows_failed");
  return (await response.json()) as RowsPage;
}
