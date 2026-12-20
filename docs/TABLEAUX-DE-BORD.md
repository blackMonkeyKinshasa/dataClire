# Tableaux de bord : qui mesure quoi, pourquoi, et ce que chaque rôle peut faire

Référence : [ADR 0015](adr/0015-tableaux-de-bord.md). Le texte des rôles vient de
`lib/monitoring/roles.ts` (affiché dans l'onglet « Rôles et droits » des deux tableaux
de bord). Les droits sont appliqués par la base (RLS et fonctions `security definer`) :
ce document les décrit, il ne les accorde pas.

## Deux écrans

| Écran | Pour qui | Onglets |
|---|---|---|
| `/app/organisation` — « Tableau de bord » | tout membre d'une organisation ; le contenu dépend du rôle | Vue d'ensemble · Terrain (chercheur et plus) · Équipe, Consommation, Réglages (administrateurs) · Rôles et droits |
| `/admin` — « Console de la plateforme » | équipe DataClira (`platform_admins`, double authentification obligatoire) | Santé · Croissance · Organisations · Incidents · Vérifications · Équipe DataClira · Rôles et droits |

Chaque tableau de bord porte une période (7, 30 ou 90 jours) comparée à la période
précédente de même durée ; chaque graphique a sa phrase « pourquoi » et sa vue en tableau
(« Voir les chiffres »).

## Ce que l'on mesure, et d'où vient la méthode

- **Terrain** (pratiques des enquêtes de terrain, [IPA — qualité des
  données](https://data.poverty-action.org/), [Banque mondiale DIME —
  Monitoring Data Quality](https://dimewiki.worldbank.org/Monitoring_Data_Quality),
  [SurveyCTO — tableaux de suivi](https://www.surveycto.com/)) : fiches par agent et par
  jour actif, durée médiane des entretiens, entretiens trop courts (moins d'un tiers de la
  médiane de l'enquête, dès 10 fiches chronométrées), part des fiches signalées, délai de
  réponse aux corrections, silence d'un agent. Les seuils (`AGENT_THRESHOLDS` dans
  `lib/monitoring/dashboard.ts`) sont indicatifs : ils se fixent après l'enquête pilote.
  Un signal dit où regarder, pas qui sanctionner.
- **Équipe et usage** (métriques SaaS, [PostHog](https://posthog.com/),
  [Amplitude](https://amplitude.com/)) :
  sièges utilisés, comptes dormants (rien depuis 30 jours), actifs sur 7 et 30 jours,
  consommation face aux quotas avec projection de fin de mois, activation des nouveaux
  comptes (projet créé ou équipe rejointe en 7 jours), rétention par cohorte
  hebdomadaire, adhérence (actifs du jour ÷ actifs du mois).
- **Santé de la plateforme** ([Google SRE — les quatre signaux d'or](https://sre.google/sre-book/monitoring-distributed-systems/),
  [SLO et budget d'erreur](https://sre.google/workbook/error-budget-policy/)) : trafic
  (fiches et tâches), erreurs, latence p95 des tâches, saturation (file d'attente, tâches
  bloquées, organisations à plus de 80 % d'un quota), disponibilité par composant face à
  l'objectif de 99,5 % et budget d'erreur restant.

Un « jour actif » est enregistré au plus une fois par jour et par personne
(`record_activity()`, table `user_activity_days`, purgée après 400 jours) ; aucune page
visitée n'est gardée. La console `/admin` ne voit que des agrégats, jamais de données de
recherche.

## Rôles dans une organisation

### Propriétaire (`owner`)

Responsable de l'espace : équipe, offre, conformité.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Sièges utilisés et comptes dormants | Payer pour des personnes qui travaillent, retirer les accès oubliés (sécurité). |
| Consommation face aux quotas, projection de fin de mois | Changer d'offre avant d'être bloqué en pleine collecte. |
| Avancement et qualité de toutes les enquêtes | Tenir les délais et la qualité promis aux bailleurs. |
| Erreurs et tâches en échec | Savoir si un problème vient de l'outil ou des données. |

**Ce qu'il peut faire**

- Tout ce que fait un administrateur
- Nommer, rétrograder ou retirer un administrateur ou un propriétaire
- Demander la vérification de l'organisation
- Régler la politique d'IA de l'espace

**Ce qu'il ne peut pas faire**

- Retirer le dernier propriétaire (la base le refuse)

### Administrateur (`admin`)

Gère l'équipe et l'exploitation au quotidien.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Personnes actives par jour, dernière activité de chacun | Repérer qui décroche et qui a besoin d'aide. |
| Invitations en attente | Relancer ou annuler une invitation qui expire sous 7 jours. |
| Quotas, erreurs, tâches | Agir avant que l'équipe soit bloquée. |

**Ce qu'il peut faire**

- Inviter un membre (chercheur, analyste, lecteur)
- Changer le rôle ou retirer un membre non administrateur
- Annuler une invitation
- Choisir le stockage par défaut des nouveaux projets
- Voir tous les projets, même restreints

**Ce qu'il ne peut pas faire**

- Toucher aux administrateurs et propriétaires

### Chercheur (`researcher`)

Conduit les enquêtes et l'équipe de terrain.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Fiches par jour et par enquête | Tenir le calendrier de collecte. |
| Productivité par agent (fiches par jour actif) | Répartir la charge, repérer un agent bloqué. |
| Entretiens trop courts, fiches à vérifier, durée médiane | Signaux de qualité : un entretien trois fois plus court que la médiane mérite une vérification. |
| Demandes de correction ouvertes et délai de réponse | Corriger pendant que l'agent est encore sur place. |

**Ce qu'il peut faire**

- Créer et publier des enquêtes, créer des agents et leurs codes
- Signaler une fiche, valider une correction, réattribuer
- Publier un rapport final

**Ce qu'il ne peut pas faire**

- Voir l'équipe, la consommation et les quotas de l'espace

### Analyste (`analyst`)

Nettoie et analyse les données.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Avancement des enquêtes et part de fiches à vérifier | Savoir quand les données seront prêtes à analyser. |
| Fiches reçues non encore importées | Ne pas analyser une version incomplète. |

**Ce qu'il peut faire**

- Nettoyer, transformer, exporter, rédiger le rapport

**Ce qu'il ne peut pas faire**

- Voir les chiffres nominatifs des agents de terrain
- Gérer l'équipe

### Lecteur (`viewer`)

Consulte, ne modifie rien.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Avancement des enquêtes des projets ouverts | Suivre l'étude sans risque de la modifier. |

**Ce qu'il peut faire**

- Lire les projets non restreints et les rapports

**Ce qu'il ne peut pas faire**

- Modifier une donnée, voir les agents, l'équipe ou la consommation

## Rôles de terrain (agents)

### Superviseur de terrain (`supervisor`)

Encadre des enquêteurs, sur le téléphone.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Fiches envoyées par son équipe, corrections demandées | Relancer et corriger sur place. |

**Ce qu'il peut faire**

- Remplir des fiches, répondre aux demandes de correction

**Ce qu'il ne peut pas faire**

- Entrer dans l'espace de l'organisation (pas de compte membre)

### Enquêteur (`enumerator`)

Collecte sur le téléphone avec un code d'accès.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Ses fiches prêtes, envoyées, à corriger | Ne rien perdre et corriger vite. |

**Ce qu'il peut faire**

- Remplir et envoyer des fiches, corriger celles qui sont signalées

**Ce qu'il ne peut pas faire**

- Voir les fiches des autres ou les tableaux de bord

## Équipe DataClira (console /admin, double authentification)

### Superadmin DataClira (`superadmin`)

Équipe DataClira : tout ce que fait le support, plus l'équipe elle-même.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Qui a accès à la console | Principe du moindre privilège. |

**Ce qu'il peut faire**

- Nommer, changer ou retirer un membre de l'équipe DataClira

**Ce qu'il ne peut pas faire**

- Lire les données de recherche d'une organisation (fiches, jeux de données, rapports non publiés)
- Se retirer soi-même

### Support DataClira (`support`)

Réagit aux incidents et vérifie les organisations.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Disponibilité face à l'objectif (99,5 %), budget d'erreur | Décider s'il faut geler les nouveautés pour fiabiliser. |
| Erreurs groupées, organisations touchées | Traiter d'abord ce qui touche le plus de monde. |

**Ce qu'il peut faire**

- Publier et clore un incident (bandeau visible par tous)
- Valider ou refuser une vérification d'organisation

**Ce qu'il ne peut pas faire**

- Lire les données de recherche d'une organisation (fiches, jeux de données, rapports non publiés)

### Observateur DataClira (`observer`)

Lit la santé et l'usage, sans agir.

| Ce qu'il mesure | Pourquoi |
|---|---|
| Signaux d'or : trafic, erreurs, latence, saturation | Les quatre mesures minimales d'un service fiable (Google SRE). |
| Inscriptions, actifs, activation, rétention par cohorte | Savoir si les nouveaux comptes trouvent leur utilité. |
| Organisations proches de leurs limites | Prévenir avant un blocage. |

**Ce qu'il peut faire**

- Consulter les agrégats

**Ce qu'il ne peut pas faire**

- Lire les données de recherche d'une organisation (fiches, jeux de données, rapports non publiés)
- Publier un incident ou valider une organisation

## Fonctions de la base

| Fonction | Accès | Rôle |
|---|---|---|
| `org_dashboard(p_org, p_days)` | tout membre ; « Terrain » dès chercheur, équipe et consommation pour les administrateurs | tout le tableau de bord d'organisation en un appel |
| `platform_dashboard(p_days)` | observateur et plus, `aal2` | santé, croissance, saturation |
| `platform_staff()` · `platform_set_admin_by_email()` | observateur · superadmin | équipe DataClira |
| `my_invitations()` · `accept_invitation()` | la personne invitée | rejoindre une organisation (aucun e-mail n'est envoyé : l'invitation s'affiche à la connexion) |
| `invite_member` · `change_member_role` · `remove_member` · `revoke_invitation` | administrateur ; un propriétaire seul gère administrateurs et propriétaires | gestion de l'équipe |
