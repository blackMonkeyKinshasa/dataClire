"use client";

import { isCloudAuthEnabled } from "@/lib/auth/mode";
import { tableToCsvParts } from "@/lib/engine/parse";
import { createClient } from "@/lib/supabase/client";
import type { CloudLink, Project, StorageMode } from "@/types";

/**
 * Choix « cloud ou local » (ADR 0012). Local reste le défaut et fonctionne sans compte.
 * En cloud, seule la version RAW part : fichier CSV dans le stockage de l'organisation
 * (`org/{org}/projects/{p}/datasets/{d}/raw/{sha}.csv`) + lignes research_projects,
 * datasets, dataset_versions. Les droits sont ceux de RLS (rôle « researcher » minimum).
 */

export type CloudOrg = {
  id: string;
  name: string;
  kind: "personal" | "team";
  role: "owner" | "admin" | "researcher" | "analyst" | "viewer";
  defaultStorage: StorageMode;
  /** Organisation vérifiée par l'équipe Moko (badge), sinon null. */
  verifiedAt: string | null;
  /** Logo (bucket public « org-logos »), exigé pour demander la vérification. */
  logoPath: string | null;
};

export type CloudContext = {
  userId: string;
  orgs: CloudOrg[];
  /** Préférence du profil ; null = demander à chaque projet. */
  preference: StorageMode | null;
  phone: string | null;
};

const WRITE_ROLES = new Set(["owner", "admin", "researcher"]);

export function canWriteTo(org: CloudOrg) {
  return WRITE_ROLES.has(org.role);
}

/** Mode proposé par défaut : préférence du profil, sinon celle de l'organisation. */
export function suggestedStorage(context: CloudContext | null, org: CloudOrg | undefined): StorageMode {
  if (!context || !org || !canWriteTo(org)) return "local";
  return context.preference ?? org.defaultStorage;
}

export async function loadCloudContext(): Promise<CloudContext | null> {
  if (!isCloudAuthEnabled()) return null;
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user || user.is_anonymous) return null;

  const [members, profile] = await Promise.all([
    supabase
      .from("organization_members")
      .select("role, organizations(id, name, kind, default_storage, verified_at, logo_path)")
      .eq("user_id", user.id),
    supabase.from("profiles").select("storage_preference, phone").eq("id", user.id).maybeSingle(),
  ]);
  if (members.error) throw members.error;

  type Row = { role: CloudOrg["role"]; organizations: { id: string; name: string; kind: CloudOrg["kind"]; default_storage: StorageMode; verified_at: string | null; logo_path: string | null } | null };
  const orgs = ((members.data ?? []) as unknown as Row[])
    .filter((row) => row.organizations)
    .map((row) => ({
      id: row.organizations!.id,
      name: row.organizations!.name,
      kind: row.organizations!.kind,
      role: row.role,
      defaultStorage: row.organizations!.default_storage,
      verifiedAt: row.organizations!.verified_at ?? null,
      logoPath: row.organizations!.logo_path ?? null,
    }))
    // Organisations d'équipe d'abord : c'est là que se fait le travail partagé.
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "team" ? -1 : 1));

  return {
    userId: user.id,
    orgs,
    preference: (profile.data?.storage_preference as StorageMode | null) ?? null,
    phone: (profile.data?.phone as string | null) ?? null,
  };
}

export async function sha256Hex(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function rawCsv(project: Pick<Project, "raw">) {
  const columns = project.raw.names;
  const indices = Array.from({ length: project.raw.rowCount }, (_, index) => index);
  return new Blob(tableToCsvParts(project.raw, indices, columns), { type: "text/csv" });
}

/** Envoie la version RAW d'un projet local dans l'organisation choisie. */
export async function uploadProjectToCloud(project: Project, org: Pick<CloudOrg, "id" | "name">): Promise<CloudLink> {
  const supabase = createClient();
  // Budget déjà ouvert pour ce projet : les données rejoignent ce même projet cloud.
  const kept =
    project.budget?.orgId === org.id
      ? (await supabase.from("research_projects").select("id").eq("id", project.budget.projectId).is("archived_at", null).maybeSingle<{ id: string }>()).data
      : null;
  const { data: created, error: projectError } = kept
    ? { data: kept, error: null }
    : await supabase
        .from("research_projects")
        .insert({
          org_id: org.id,
          name: project.name.slice(0, 200),
          discipline: project.discipline.slice(0, 100) || null,
          description: project.description.slice(0, 5000) || null,
        })
        .select("id")
        .single();
  if (projectError || !created) throw projectError ?? new Error("project");

  const datasetId = crypto.randomUUID();
  const source = project.dataset.source === "kobo" || project.dataset.source === "odk" ? project.dataset.source : "upload";
  const { error: datasetError } = await supabase.from("datasets").insert({
    id: datasetId,
    org_id: org.id,
    project_id: created.id,
    name: project.dataset.name.slice(0, 200) || project.name.slice(0, 200),
    source,
  });
  if (datasetError) throw datasetError;

  const blob = rawCsv(project);
  const sha = await sha256Hex(blob);
  const prefix = `org/${org.id}/projects/${created.id}/datasets/${datasetId}/raw`;
  const upload = await supabase.storage.from("datasets").upload(`${prefix}/${sha}.csv`, blob, {
    contentType: "text/csv",
    upsert: false,
  });
  if (upload.error) throw upload.error;

  const versionId = crypto.randomUUID();
  const { error: versionError } = await supabase.from("dataset_versions").insert({
    id: versionId,
    dataset_id: datasetId,
    stage: "raw",
    label: "RAW",
    storage_prefix: prefix,
    original_filename: project.dataset.originalFilename?.slice(0, 255) ?? null,
    content_sha256: sha,
    row_count: project.raw.rowCount,
    column_count: project.raw.names.length,
    schema: project.codebook.map((variable) => ({ name: variable.name, type: variable.type, label: variable.label })),
    dsl_version: "1",
  });
  if (versionError) throw versionError;
  await supabase.from("datasets").update({ current_version_id: versionId }).eq("id", datasetId);

  return {
    orgId: org.id,
    orgName: org.name,
    projectId: created.id,
    datasetId,
    versionId,
    syncedAt: new Date().toISOString(),
  };
}

export type CloudProjectSummary = {
  projectId: string;
  orgId: string;
  orgName: string;
  name: string;
  discipline: string | null;
  description: string | null;
  updatedAt: string;
  dataset: { id: string; name: string; versionId: string | null; rowCount: number | null; path: string | null; filename: string | null } | null;
};

/** Projets cloud lisibles par l'utilisateur (toutes organisations). */
export async function listCloudProjects(): Promise<CloudProjectSummary[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("research_projects")
    .select(
      "id, org_id, name, discipline, description, updated_at, organizations(name), datasets(id, name, current_version_id, dataset_versions!dataset_versions_org_id_dataset_id_fkey(id, stage, row_count, storage_prefix, content_sha256, original_filename))",
    )
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw error;

  type Version = { id: string; stage: string; row_count: number | null; storage_prefix: string | null; content_sha256: string | null; original_filename: string | null };
  type Row = {
    id: string; org_id: string; name: string; discipline: string | null; description: string | null; updated_at: string;
    organizations: { name: string } | null;
    datasets: Array<{ id: string; name: string; current_version_id: string | null; dataset_versions: Version[] }>;
  };
  return ((data ?? []) as unknown as Row[]).map((row) => {
    const dataset = row.datasets[0];
    const raw = dataset?.dataset_versions.find((version) => version.stage === "raw");
    return {
      projectId: row.id,
      orgId: row.org_id,
      orgName: row.organizations?.name ?? "",
      name: row.name,
      discipline: row.discipline,
      description: row.description,
      updatedAt: row.updated_at,
      dataset: dataset
        ? {
            id: dataset.id,
            name: dataset.name,
            versionId: raw?.id ?? null,
            rowCount: raw?.row_count ?? null,
            path: raw?.storage_prefix && raw.content_sha256 ? `${raw.storage_prefix}/${raw.content_sha256}.csv` : null,
            filename: raw?.original_filename ?? null,
          }
        : null,
    };
  });
}

/** Télécharge le CSV RAW d'un projet cloud, pour l'ouvrir sur cet appareil. */
export async function downloadRaw(path: string): Promise<File> {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from("datasets").download(path);
  if (error || !data) throw error ?? new Error("download");
  return new File([data], path.split("/").pop() ?? "raw.csv", { type: "text/csv" });
}

export async function savePreferences(userId: string, values: { phone?: string | null; storage_preference?: StorageMode | null }) {
  const supabase = createClient();
  const { error } = await supabase.from("profiles").update(values).eq("id", userId);
  if (error) throw error;
}

export async function setOrgDefaultStorage(orgId: string, mode: StorageMode) {
  const supabase = createClient();
  const { error } = await supabase.from("organizations").update({ default_storage: mode }).eq("id", orgId);
  if (error) throw error;
}

/** Envoie un projet du magasin local dans le cloud et mémorise le lien. */
export async function sendProjectToCloud(projectId: string, org: Pick<CloudOrg, "id" | "name">) {
  const { useAppStore } = await import("@/lib/store/app-store");
  const project = useAppStore.getState().projects.find((item) => item.id === projectId);
  if (!project) throw new Error("project");
  const link = await uploadProjectToCloud(project, org);
  useAppStore.getState().updateProject(projectId, (current) => ({ ...current, storage: "cloud", cloud: link, cloudTarget: undefined }));
  return link;
}
