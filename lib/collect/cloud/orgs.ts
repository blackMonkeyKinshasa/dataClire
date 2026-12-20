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
 * Espace proposé pour un nouveau projet (ADR 0020 : aucune organisation imposée).
 * L'organisation au nom de l'institution saisie à l'inscription si la personne en est
 * membre ; sinon sa première organisation d'équipe ; sinon son espace personnel.
 * Créer l'organisation de l'institution reste un choix, jamais la valeur par défaut.
 */
export function suggestedOrg(orgs: Pick<CloudOrg, "id" | "name" | "kind">[], institution: string) {
  const named = institution ? orgs.find((org) => org.kind === "team" && sameName(org.name, institution)) : undefined;
  return (named ?? orgs.find((org) => org.kind === "team") ?? orgs.find((org) => org.kind === "personal") ?? orgs[0])?.id ?? "";
}
