# 0020 — Organisation facultative, invitations par e-mail, personnes de terrain de l'organisation

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0010 (multi-tenant), 0018 (notifications), 0019 (équipes par enquête)

## Contexte

- À l'inscription, la collecte proposait d'office de créer une organisation au nom de
  l'institution saisie : une personne seule se retrouvait avec une organisation inutile.
- Inviter quelqu'un enregistrait seulement l'invitation : aucun message, à la personne
  de penser à se connecter ; pas de refus possible.
- Les enquêteurs et superviseurs appartenaient à un projet : impossible de garder la
  même équipe de terrain d'un projet à l'autre, et l'organisation ne choisissait pas le
  superviseur de chaque enquêteur.

## Décision

- **Organisation facultative** : chacun a son espace personnel (créé à l'inscription,
  comme avant). L'institution du profil n'est qu'une information. La collecte propose
  l'espace personnel (ou l'organisation d'équipe dont la personne est déjà membre) ;
  créer l'organisation de l'institution est une option. Sur `/app/organisation`, une
  personne seule voit « Vous travaillez seul » et « Créer une organisation ».
- **Invitation par e-mail** (`POST /api/organisations/invitations`, droits vérifiés par
  `invite_member` avec la session de l'admin) :
  - la personne s'est déjà connectée : notification `org.invitation` (Accepter / Refuser
    dans le panneau, et carte sur `/app/organisation`) ;
  - pas de compte : e-mail d'invitation (Supabase Auth, modèle `invite`) avec un lien vers
    `/login?email=…&next=/app/organisation` ; à l'inscription, la base transforme les
    invitations en attente en notifications ;
  - refus (`decline_invitation`) : l'autrice est prévenue (`org.invitation_declined`) ;
  - inviter de nouveau : invitation reprise (rôle, délai de 7 jours) ; expirée : remplacée ;
    100 invitations par jour et par organisation.
- **Plusieurs organisations** : déjà permis par `organization_members` ; on peut
  maintenant **quitter** une organisation (bouton « Quitter », sauf dernier propriétaire).
- **Personnes de terrain de l'organisation** : `field_agents.project_id` devient le projet
  d'origine (facultatif, gardé si le projet est supprimé). Droits : rôle researcher dans
  l'organisation. Pseudonyme unique dans l'organisation.
- **Superviseur choisi par l'organisation** : `field_agents.supervisor_id` (enquêteur →
  superviseur actif de la même organisation). Le choix s'applique aux enquêtes non
  clôturées que ce superviseur encadre (l'enquêteur rejoint son équipe, quitte celle de
  l'ancien) ; un superviseur ajouté à une enquête y amène son équipe. L'onglet « Équipes »
  (ADR 0019) permet encore d'ajuster une enquête. Superviseur retiré : équipe libérée.

## Conséquences, fonctionnalité par fonctionnalité

| Fonctionnalité | Ce qui change |
|---|---|
| Inscription, `/bienvenue` | Aucune organisation créée ; l'institution est marquée « facultatif ». |
| Connexion | `/login?email=` pré-remplit l'adresse (lien d'invitation) ; `next` respecté. |
| Projets (local / cloud) | Inchangé : un projet vit dans l'espace personnel ou une organisation. |
| Collecte | Champ « Espace » : espace personnel par défaut, création d'organisation en option. Enquêteurs et superviseurs listés pour toute l'organisation ; cases « enquêtes de ce projet » sans toucher à celles des autres projets ; choix du superviseur de chaque enquêteur. |
| Téléphone | Affiche l'organisation (ou le nom du propriétaire d'un espace personnel), plus le projet. |
| Équipes d'enquête (0019) | Préremplies par les équipes d'organisation ; superviseur d'un autre projet de l'organisation accepté. |
| Budget | Salaires : toute personne de terrain de l'organisation. |
| Données importées | Pseudonymes de toute l'organisation ; un doublon de pseudonyme entre deux projets d'une même organisation reçoit un nouveau pseudonyme (journalisé `field_agent.pseudonym_changed`). |
| Tableaux de bord | Invitations refusées comptées comme closes ; terrain inchangé (déjà par organisation). |
| Notifications | Deux types : `org.invitation` (toujours reçue, avec actions), `org.invitation_declined` (réglable). |
| Publications, assistance, vérification | Inchangées ; une publication « interne » d'un espace personnel reste visible de la seule personne. |
| Mode local sans compte | Inchangé. |

## Mise en production

- Migrations `20261225090000_survey_teams.sql` puis `20261226090000_org_people_invitations.sql` : appliquées sur clera_prod le 20/12/2026.
- E-mail d'invitation : modèle « Invite user » du tableau de bord Supabase (Auth → Emails),
  contenu de `supabase/templates/invite.html` ; l'URL du site doit être dans les « Redirect
  URLs ». Sans ce modèle, l'e-mail part avec le texte par défaut de Supabase (le lien
  mène quand même à la connexion).
- Clé `SUPABASE_SECRET_KEY` côté serveur (déjà utilisée par les sondes) : sans elle,
  l'invitation est enregistrée mais aucun e-mail ne part (l'interface le dit).
