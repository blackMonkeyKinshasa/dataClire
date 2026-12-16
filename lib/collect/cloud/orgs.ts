/** Organisation proposée pour un nouveau projet de collecte. */
import type { CloudOrg } from "@/lib/cloud/projects";

/** Valeur du choix « créer l'organisation saisie à l'inscription ». */
export const NEW_ORG = "__institution__";

export const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;

/** Identifiant d'URL d'une organisation (unique grâce au suffixe tiré au hasard). */
export function orgSlug(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/, "");
  const suffix = crypto.randomUUID().slice(0, 6);
  return `${base || "org"}-${suffix}`;
}

/**
 * Organisation proposée pour un nouveau projet : celle saisie à l'inscription
 * (institution du profil). Déjà membre d'une organisation de ce nom : elle ; sinon, la
 * créer ; sans institution : la première organisation.
 */
export function suggestedOrg(orgs: Pick<CloudOrg, "id" | "name">[], institution: string) {
  if (!institution) return orgs[0]?.id ?? "";
  return orgs.find((org) => sameName(org.name, institution))?.id ?? NEW_ORG;
}
