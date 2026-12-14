/**
 * Rôles d'une organisation (phase cloud, Supabase) et ce que chacun peut faire.
 * Les mêmes règles sont appliquées par la base (RLS, supabase/migrations/20261203090100_tenancy.sql) ;
 * ce module sert à l'interface : afficher ou cacher les boutons, refuser un export.
 *
 * - investigateur : accès total (données, formulaires, équipe, exports).
 * - contrôleur de terrain : voit toutes les données sans rien modifier ; ne télécharge
 *   que les rapports de données aberrantes.
 * - superviseur : ne voit que les rapports de données aberrantes des enquêteurs placés
 *   sous sa supervision, et peut les télécharger.
 * - enquêteur : saisit des fiches dans l'application ; ne voit aucune donnée, pas même
 *   les siennes une fois envoyées.
 */
import { tr } from "@/lib/i18n";

export const ORG_ROLES = ["investigateur", "controleur", "superviseur", "enqueteur"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export type Permission =
  | "data.view" // voir les fiches collectées
  | "data.edit" // corriger, nettoyer, supprimer
  | "data.download" // exporter la base (CSV, Excel, scripts)
  | "anomalies.view" // voir le rapport des données aberrantes
  | "anomalies.download" // télécharger ce rapport
  | "collect.submit" // saisir une fiche
  | "forms.manage" // créer / publier les formulaires
  | "team.manage"; // inviter, attribuer les rôles et les supervisions

const GRANTS: Record<OrgRole, readonly Permission[]> = {
  investigateur: [
    "data.view",
    "data.edit",
    "data.download",
    "anomalies.view",
    "anomalies.download",
    "collect.submit",
    "forms.manage",
    "team.manage",
  ],
  controleur: ["data.view", "anomalies.view", "anomalies.download"],
  superviseur: ["anomalies.view", "anomalies.download"],
  enqueteur: ["collect.submit"],
};

export function can(role: OrgRole | null | undefined, permission: Permission) {
  return !!role && GRANTS[role].includes(permission);
}

export function permissionsOf(role: OrgRole) {
  return [...GRANTS[role]];
}

export interface Viewer {
  userId: string;
  role: OrgRole;
  /** Enquêteurs placés sous la supervision de ce membre (superviseur). */
  supervised?: readonly string[];
}

/** Les problèmes signalés sur une fiche de cet enquêteur sont-ils visibles ? */
export function canSeeAnomaliesOf(viewer: Viewer, enumeratorId: string) {
  if (!can(viewer.role, "anomalies.view")) return false;
  if (viewer.role === "superviseur") return (viewer.supervised ?? []).includes(enumeratorId);
  return true;
}

/** Une fiche collectée est-elle visible ? (jamais pour l'enquêteur, même la sienne) */
export function canSeeSubmission(viewer: Viewer) {
  return can(viewer.role, "data.view");
}

/** Filtre une liste de problèmes selon le rôle (même règle que la RLS). */
export function visibleAnomalies<T extends { enumeratorId: string }>(viewer: Viewer, items: readonly T[]) {
  return items.filter((item) => canSeeAnomaliesOf(viewer, item.enumeratorId));
}

export function roleLabel(role: OrgRole) {
  switch (role) {
    case "investigateur":
      return tr("Investigateur", "Investigator");
    case "controleur":
      return tr("Contrôleur de terrain", "Field controller");
    case "superviseur":
      return tr("Superviseur", "Supervisor");
    case "enqueteur":
      return tr("Enquêteur", "Enumerator");
  }
}

export function roleDescription(role: OrgRole) {
  switch (role) {
    case "investigateur":
      return tr("Accès total : données, formulaires, équipe et exports.", "Full access: data, forms, team and exports.");
    case "controleur":
      return tr(
        "Voit toutes les données sans rien modifier ; ne télécharge que les rapports de données aberrantes.",
        "Sees all the data without changing anything; downloads only the outlier-data reports.",
      );
    case "superviseur":
      return tr(
        "Voit et télécharge seulement les rapports de données aberrantes de ses enquêteurs.",
        "Sees and downloads only the outlier-data reports of their enumerators.",
      );
    case "enqueteur":
      return tr("Saisit les fiches dans l'application ; ne voit aucune donnée, même les siennes.", "Enters forms in the app; sees no data, not even their own.");
  }
}
