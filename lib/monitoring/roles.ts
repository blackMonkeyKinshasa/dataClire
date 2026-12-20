import { tr } from "@/lib/i18n";

/**
 * Qui mesure quoi, pourquoi, et ce que chaque privilège permet de faire (ADR 0015).
 * Source unique : affichée dans les tableaux de bord (« Rôles et droits ») et reprise
 * dans docs/TABLEAUX-DE-BORD.md. Les droits eux-mêmes sont appliqués par la base
 * (RLS et fonctions) : ce texte les décrit, il ne les accorde pas.
 */

export type RoleKey =
  | "owner"
  | "admin"
  | "researcher"
  | "analyst"
  | "viewer"
  | "supervisor"
  | "enumerator"
  | "superadmin"
  | "support"
  | "observer";

export type RoleGuide = {
  key: RoleKey;
  group: "organisation" | "field" | "platform";
  label: string;
  summary: string;
  measures: Array<{ what: string; why: string }>;
  actions: string[];
  never: string[];
};

export const ORG_ROLES: RoleKey[] = ["owner", "admin", "researcher", "analyst", "viewer"];
export const FIELD_ROLES: RoleKey[] = ["supervisor", "enumerator"];
export const PLATFORM_ROLES: RoleKey[] = ["superadmin", "support", "observer"];

export function roleLabel(key: string): string {
  return roleGuide(key as RoleKey)?.label ?? key;
}

export function roleGuide(key: RoleKey): RoleGuide | undefined {
  return roleGuides().find((role) => role.key === key);
}

export function roleGuides(): RoleGuide[] {
  const noResearchData = tr(
    "Lire les données de recherche d'une organisation (fiches, jeux de données, rapports non publiés)",
    "Read an organisation's research data (submissions, datasets, unpublished reports)",
  );
  return [
    {
      key: "owner",
      group: "organisation",
      label: tr("Propriétaire", "Owner"),
      summary: tr("Responsable de l'espace : équipe, offre, conformité.", "Accountable for the space: team, plan, compliance."),
      measures: [
        { what: tr("Sièges utilisés et comptes dormants", "Seats used and dormant accounts"), why: tr("Payer pour des personnes qui travaillent, retirer les accès oubliés (sécurité).", "Pay for people who work, remove forgotten access (security).") },
        { what: tr("Consommation face aux quotas, projection de fin de mois", "Usage against quotas, end-of-month projection"), why: tr("Changer d'offre avant d'être bloqué en pleine collecte.", "Change plan before being blocked mid-collection.") },
        { what: tr("Avancement et qualité de toutes les enquêtes", "Progress and quality of every survey"), why: tr("Tenir les délais et la qualité promis aux bailleurs.", "Meet the deadlines and quality promised to funders.") },
        { what: tr("Erreurs et tâches en échec", "Errors and failed jobs"), why: tr("Savoir si un problème vient de l'outil ou des données.", "Know whether a problem comes from the tool or the data.") },
      ],
      actions: [
        tr("Tout ce que fait un administrateur", "Everything an admin does"),
        tr("Nommer, rétrograder ou retirer un administrateur ou un propriétaire", "Appoint, demote or remove an admin or owner"),
        tr("Changer le rôle de tous les membres en une fois, administrateurs compris", "Change every member's role at once, admins included"),
        tr("Demander la vérification de l'organisation", "Request organisation verification"),
        tr("Régler la politique d'IA de l'espace", "Set the space's AI policy"),
      ],
      never: [tr("Retirer le dernier propriétaire (la base le refuse)", "Remove the last owner (the database refuses)")],
    },
    {
      key: "admin",
      group: "organisation",
      label: tr("Administrateur", "Admin"),
      summary: tr("Gère l'équipe et l'exploitation au quotidien.", "Runs the team and day-to-day operations."),
      measures: [
        { what: tr("Personnes actives par jour, dernière activité de chacun", "People active per day, each person's last activity"), why: tr("Repérer qui décroche et qui a besoin d'aide.", "Spot who is dropping off and who needs help.") },
        { what: tr("Invitations en attente", "Pending invitations"), why: tr("Relancer ou annuler une invitation qui expire sous 7 jours.", "Chase or cancel an invitation that expires within 7 days.") },
        { what: tr("Quotas, erreurs, tâches", "Quotas, errors, jobs"), why: tr("Agir avant que l'équipe soit bloquée.", "Act before the team is blocked.") },
      ],
      actions: [
        tr("Inviter un membre (chercheur, analyste, lecteur)", "Invite a member (researcher, analyst, viewer)"),
        tr("Changer le rôle ou retirer un membre non administrateur, un par un ou en lot", "Change the role of, or remove, a non-admin member, one by one or in bulk"),
        tr("Tenir le budget de tous les projets", "Keep the budget of every project"),
        tr("Annuler une invitation", "Revoke an invitation"),
        tr("Choisir le stockage par défaut des nouveaux projets", "Choose the default storage for new projects"),
        tr("Voir tous les projets, même restreints", "See every project, restricted ones included"),
      ],
      never: [tr("Toucher aux administrateurs et propriétaires", "Change admins and owners")],
    },
    {
      key: "researcher",
      group: "organisation",
      label: tr("Chercheur", "Researcher"),
      summary: tr("Conduit les enquêtes et l'équipe de terrain.", "Runs surveys and the field team."),
      measures: [
        { what: tr("Fiches par jour et par enquête", "Submissions per day and per survey"), why: tr("Tenir le calendrier de collecte.", "Keep the collection schedule.") },
        { what: tr("Productivité par agent (fiches par jour actif)", "Productivity per agent (submissions per active day)"), why: tr("Répartir la charge, repérer un agent bloqué.", "Balance the load, spot a stuck agent.") },
        { what: tr("Entretiens trop courts, fiches à vérifier, durée médiane", "Too-short interviews, flagged submissions, median duration"), why: tr("Signaux de qualité : un entretien trois fois plus court que la médiane mérite une vérification.", "Quality signals: an interview three times shorter than the median deserves a check.") },
        { what: tr("Demandes de correction ouvertes et délai de réponse", "Open correction requests and answer time"), why: tr("Corriger pendant que l'agent est encore sur place.", "Fix while the agent is still on site.") },
      ],
      actions: [
        tr("Créer et publier des enquêtes, créer des agents et leurs codes", "Create and publish surveys, create agents and their codes"),
        tr("Signaler une fiche, valider une correction, réattribuer", "Flag a submission, accept a correction, reassign"),
        tr("Publier un rapport final", "Publish a final report"),
        tr("Tenir le budget de ses projets : prévisions, dépenses, salaires", "Keep the budget of their projects: plans, expenses, salaries"),
        tr("Voir le nom réel derrière chaque pseudonyme d'enquêteur", "See the real name behind each enumerator pseudonym"),
      ],
      never: [tr("Voir l'équipe, la consommation et les quotas de l'espace", "See the space's team, usage and quotas")],
    },
    {
      key: "analyst",
      group: "organisation",
      label: tr("Analyste", "Analyst"),
      summary: tr("Nettoie et analyse les données.", "Cleans and analyses data."),
      measures: [
        { what: tr("Avancement des enquêtes et part de fiches à vérifier", "Survey progress and share of flagged submissions"), why: tr("Savoir quand les données seront prêtes à analyser.", "Know when data will be ready to analyse.") },
        { what: tr("Fiches reçues non encore importées", "Received submissions not yet imported"), why: tr("Ne pas analyser une version incomplète.", "Avoid analysing an incomplete version.") },
      ],
      actions: [
        tr("Nettoyer, transformer, exporter, rédiger le rapport", "Clean, transform, export, write the report"),
        tr("Lire les fiches avec le pseudonyme de l'enquêteur (ENQ-XXXX)", "Read submissions with the enumerator's pseudonym (ENQ-XXXX)"),
      ],
      never: [
        tr("Voir le nom des agents de terrain", "See field agents' names"),
        tr("Voir le budget", "See the budget"),
        tr("Gérer l'équipe", "Manage the team"),
      ],
    },
    {
      key: "viewer",
      group: "organisation",
      label: tr("Lecteur", "Viewer"),
      summary: tr("Consulte, ne modifie rien.", "Reads, changes nothing."),
      measures: [{ what: tr("Avancement des enquêtes des projets ouverts", "Progress of surveys in open projects"), why: tr("Suivre l'étude sans risque de la modifier.", "Follow the study without risk of changing it.") }],
      actions: [tr("Lire les projets non restreints et les rapports", "Read unrestricted projects and reports")],
      never: [tr("Modifier une donnée, voir les agents, l'équipe ou la consommation", "Change data, see agents, the team or usage")],
    },
    {
      key: "supervisor",
      group: "field",
      label: tr("Superviseur de terrain", "Field supervisor"),
      summary: tr("Encadre des enquêteurs, sur le téléphone.", "Leads enumerators, on the phone."),
      measures: [{ what: tr("Fiches envoyées par son équipe, corrections demandées", "Submissions sent by their team, requested corrections"), why: tr("Relancer et corriger sur place.", "Chase and fix on site.") }],
      actions: [tr("Remplir des fiches, répondre aux demandes de correction", "Fill in submissions, answer correction requests")],
      never: [tr("Entrer dans l'espace de l'organisation (pas de compte membre)", "Enter the organisation space (no member account)")],
    },
    {
      key: "enumerator",
      group: "field",
      label: tr("Enquêteur", "Enumerator"),
      summary: tr("Collecte sur le téléphone avec un code d'accès.", "Collects on the phone with an access code."),
      measures: [{ what: tr("Ses fiches prêtes, envoyées, à corriger", "Their submissions ready, sent, to fix"), why: tr("Ne rien perdre et corriger vite.", "Lose nothing and fix fast.") }],
      actions: [tr("Remplir et envoyer des fiches, corriger celles qui sont signalées", "Fill in and send submissions, fix flagged ones")],
      never: [tr("Voir les fiches des autres ou les tableaux de bord", "See other people's submissions or dashboards")],
    },
    {
      key: "superadmin",
      group: "platform",
      label: tr("Superadmin DataClira", "DataClira superadmin"),
      summary: tr("Équipe DataClira : tout ce que fait le support, plus l'équipe elle-même.", "DataClira team: everything support does, plus the team itself."),
      measures: [{ what: tr("Qui a accès à la console", "Who can access the console"), why: tr("Principe du moindre privilège.", "Least privilege.") }],
      actions: [
        tr("Nommer, changer ou retirer un membre de l'équipe DataClira", "Appoint, change or remove a DataClira team member"),
        tr("Régler le pied de page et la vitrine du site public", "Set the public site's footer and showcase"),
      ],
      never: [noResearchData, tr("Se retirer soi-même", "Remove themselves")],
    },
    {
      key: "support",
      group: "platform",
      label: tr("Support DataClira", "DataClira support"),
      summary: tr("Réagit aux incidents et vérifie les organisations.", "Handles incidents and verifies organisations."),
      measures: [
        { what: tr("Disponibilité face à l'objectif (99,5 %), budget d'erreur", "Availability against target (99.5%), error budget"), why: tr("Décider s'il faut geler les nouveautés pour fiabiliser.", "Decide whether to freeze features to restore reliability.") },
        { what: tr("Erreurs groupées, organisations touchées", "Grouped errors, affected organisations"), why: tr("Traiter d'abord ce qui touche le plus de monde.", "Fix first what affects the most people.") },
      ],
      actions: [
        tr("Publier et clore un incident (bandeau visible par tous)", "Publish and close an incident (banner shown to everyone)"),
        tr("Valider ou refuser une vérification d'organisation", "Approve or reject an organisation verification"),
        tr("Répondre aux tickets d'assistance, les prioriser, les résoudre", "Answer, prioritise and resolve support tickets"),
      ],
      never: [noResearchData],
    },
    {
      key: "observer",
      group: "platform",
      label: tr("Observateur DataClira", "DataClira observer"),
      summary: tr("Lit la santé et l'usage, sans agir.", "Reads health and usage, without acting."),
      measures: [
        { what: tr("Signaux d'or : trafic, erreurs, latence, saturation", "Golden signals: traffic, errors, latency, saturation"), why: tr("Les quatre mesures minimales d'un service fiable (Google SRE).", "The four minimal measures of a reliable service (Google SRE).") },
        { what: tr("Inscriptions, actifs, activation, rétention par cohorte", "Sign-ups, active users, activation, cohort retention"), why: tr("Savoir si les nouveaux comptes trouvent leur utilité.", "Know whether new accounts find value.") },
        { what: tr("Organisations proches de leurs limites", "Organisations near their limits"), why: tr("Prévenir avant un blocage.", "Warn before a block.") },
      ],
      actions: [tr("Consulter les agrégats", "Read aggregates"), tr("Lire les tickets d'assistance", "Read support tickets")],
      never: [noResearchData, tr("Publier un incident ou valider une organisation", "Publish an incident or approve an organisation")],
    },
  ];
}

export type OrgRoleKey = "owner" | "admin" | "researcher" | "analyst" | "viewer";
const ORG_RANK: Record<OrgRoleKey, number> = { owner: 0, admin: 1, researcher: 2, analyst: 3, viewer: 4 };

export type Privilege = { key: string; label: string; min: OrgRoleKey };

/**
 * Droits d'un membre selon son rôle : un droit est ouvert à partir du rôle `min`
 * (propriétaire > administrateur > chercheur > analyste > lecteur). Même règle que
 * has_org_role() dans la base ; ce tableau la décrit, la base l'applique.
 */
export function privileges(): Privilege[] {
  return [
    { key: "read", label: tr("Lire les projets ouverts et les rapports publiés", "Read open projects and published reports"), min: "viewer" },
    { key: "data", label: tr("Lire les fiches, nettoyer, analyser, exporter", "Read submissions, clean, analyse, export"), min: "analyst" },
    { key: "pseudonyms", label: tr("Voir les enquêteurs sous pseudonyme", "See enumerators under pseudonym"), min: "analyst" },
    { key: "field", label: tr("Créer projets et enquêtes, gérer les agents de terrain (noms réels)", "Create projects and surveys, manage field agents (real names)"), min: "researcher" },
    { key: "publish", label: tr("Publier un rapport final", "Publish a final report"), min: "researcher" },
    { key: "budget", label: tr("Tenir le budget du projet (prévisions, dépenses, salaires)", "Keep the project budget (plans, expenses, salaries)"), min: "researcher" },
    { key: "restricted", label: tr("Voir tous les projets, même restreints", "See every project, restricted ones included"), min: "admin" },
    { key: "team", label: tr("Inviter, changer le rôle ou retirer un membre non administrateur", "Invite, change the role of or remove a non-admin member"), min: "admin" },
    { key: "usage", label: tr("Voir l'équipe, la consommation et les quotas", "See the team, usage and quotas"), min: "admin" },
    { key: "verify", label: tr("Logo et demande de vérification de l'organisation", "Organisation logo and verification request"), min: "admin" },
    { key: "delete", label: tr("Supprimer des fiches ou des projets", "Delete submissions or projects"), min: "admin" },
    { key: "admins", label: tr("Nommer ou retirer administrateurs et propriétaires", "Appoint or remove admins and owners"), min: "owner" },
    { key: "ai", label: tr("Régler la politique d'IA de l'espace", "Set the space's AI policy"), min: "owner" },
  ];
}

export function hasPrivilege(role: OrgRoleKey, privilege: Privilege): boolean {
  return ORG_RANK[role] <= ORG_RANK[privilege.min];
}

export function privilegesOf(role: OrgRoleKey): Privilege[] {
  return privileges().filter((privilege) => hasPrivilege(role, privilege));
}

/** Membres dont `me` peut changer le rôle (même règle que change_member_role). */
export function canChangeRoleOf(me: OrgRoleKey, target: OrgRoleKey, isSelf: boolean): boolean {
  if (isSelf) return false;
  if (me === "owner") return true;
  return me === "admin" && ORG_RANK[target] > ORG_RANK.admin;
}
