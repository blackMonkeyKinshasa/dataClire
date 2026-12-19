"use client";

import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/**
 * Vérification des organisations (ADR 0014) : demande par un propriétaire ou un
 * administrateur, examen par l'équipe DataClira, badge sur l'organisation et
 * mention sur ses publications. Tout passe par les fonctions de la base.
 */

export type OrgCategory = "ngo" | "university" | "research_institute" | "public_body" | "health_facility" | "company" | "other";
export type VerificationStatus = "pending" | "approved" | "rejected" | "withdrawn" | "revoked";

export const ORG_CATEGORIES: OrgCategory[] = ["ngo", "university", "research_institute", "public_body", "health_facility", "company", "other"];

export function categoryLabel(category: OrgCategory) {
  const labels: Record<OrgCategory, () => string> = {
    ngo: () => tr("ONG / association", "NGO / non-profit"),
    university: () => tr("Université", "University"),
    research_institute: () => tr("Institut de recherche", "Research institute"),
    public_body: () => tr("Organisme public / ministère", "Public body / ministry"),
    health_facility: () => tr("Structure de santé", "Health facility"),
    company: () => tr("Entreprise / bureau d'études", "Company / consultancy"),
    other: () => tr("Autre", "Other"),
  };
  return labels[category]();
}

export interface VerificationRequest {
  id: string;
  org_id: string;
  legal_name: string;
  category: OrgCategory;
  country: string;
  registration_number: string | null;
  website: string | null;
  contact_email: string;
  contact_role: string | null;
  proof_url: string | null;
  description: string | null;
  status: VerificationStatus;
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface VerificationInput {
  legalName: string;
  category: OrgCategory;
  country: string;
  contactEmail: string;
  registrationNumber?: string;
  website?: string;
  contactRole?: string;
  proofUrl?: string;
  description?: string;
}

/** Dernières demandes de l'organisation (visibles par ses propriétaires et administrateurs). */
export async function orgVerificationRequests(orgId: string): Promise<VerificationRequest[]> {
  const { data, error } = await createClient()
    .from("organization_verifications")
    .select("id, org_id, legal_name, category, country, registration_number, website, contact_email, contact_role, proof_url, description, status, review_note, created_at, reviewed_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw error;
  return (data ?? []) as VerificationRequest[];
}

export async function requestVerification(orgId: string, input: VerificationInput) {
  const { error } = await createClient().rpc("request_org_verification", {
    p_org: orgId,
    p_legal_name: input.legalName,
    p_category: input.category,
    p_country: input.country,
    p_contact_email: input.contactEmail,
    p_registration_number: input.registrationNumber || null,
    p_website: input.website || null,
    p_contact_role: input.contactRole || null,
    p_proof_url: input.proofUrl || null,
    p_description: input.description || null,
  });
  if (error) throw error;
}

export async function withdrawVerification(requestId: string) {
  const { error } = await createClient().rpc("withdraw_org_verification", { p_request: requestId });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Équipe DataClira (console /admin)
// ---------------------------------------------------------------------------

export interface PlatformVerification extends Omit<VerificationRequest, "org_id"> {
  org_id: string;
  org_name: string;
  org_created_at: string;
  org_verified_at: string | null;
  members: number;
  publications: number;
  requester_name: string | null;
}

export async function platformVerifications(status: VerificationStatus): Promise<PlatformVerification[]> {
  const { data, error } = await createClient().rpc("platform_org_verifications", { p_status: status });
  if (error) throw error;
  return (data ?? []) as PlatformVerification[];
}

export async function reviewVerification(requestId: string, approve: boolean, note: string) {
  const { error } = await createClient().rpc("platform_review_org_verification", { p_request: requestId, p_approve: approve, p_note: note || null });
  if (error) throw error;
}

export async function revokeVerification(orgId: string, note: string) {
  const { error } = await createClient().rpc("platform_revoke_org_verification", { p_org: orgId, p_note: note });
  if (error) throw error;
}

/** Message lisible pour une erreur de la base (texte de l'exception en français). */
export function verificationErrorMessage(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === "42501") return tr("Réservé aux propriétaires et administrateurs de l'organisation.", "Organisation owners and admins only.");
  if (code === "54000") return tr("Trop de demandes cette semaine, réessayez plus tard.", "Too many requests this week, try again later.");
  if (code === "23514") return tr("Vérifiez les champs : e-mail, adresses web (https://…), pays.", "Check the fields: e-mail, web addresses (https://…), country.");
  const message = (error as { message?: string })?.message;
  return message || tr("La demande n'a pas abouti. Réessayez.", "The request failed. Try again.");
}
