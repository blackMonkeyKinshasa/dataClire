# 0019 — Plusieurs superviseurs par enquête, chacun avec son équipe

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : remplace la supervision par projet (`field_supervisions`, ADR 0009/0011) ; complète 0017 (pseudonymes)

## Contexte

- Une grande enquête (par exemple dans l'Équateur) mobilise plusieurs superviseurs,
  chacun responsable d'un groupe d'enquêteurs sur son territoire.
- L'ancienne table `field_supervisions` liait un superviseur à des enquêteurs pour tout
  le projet, sans dire pour quelle enquête ; aucun écran ne l'utilisait.

## Décision

- **Équipes par enquête** (collecte cloud seulement) :
  - `survey_supervisors (survey_id, agent_id)` : les superviseurs qui encadrent l'enquête
    (superviseur actif du même projet, vérifié par trigger) ;
  - `survey_assignments.supervisor_id` : l'équipe de l'enquêteur dans cette enquête.
    Clé étrangère composite vers `survey_supervisors (survey_id, agent_id)` : on ne peut
    rattacher qu'à un superviseur de **cette** enquête, et un enquêteur appartient à
    **une seule** équipe par enquête. Retirer un superviseur laisse ses enquêteurs sur
    l'enquête, « sans superviseur » (`on delete set null (supervisor_id)`).
  - Droits : `can_manage_field` (rôle researcher ou plus) pour composer les équipes.
- **Chercheur** : carte « Superviseurs de terrain » (code d'accès comme un enquêteur,
  pseudonyme `SUP-XXXX`) et onglet « Équipes » dans chaque enquête : ajouter un
  superviseur, ajouter ou déplacer un enquêteur, nombre de fiches et « à vérifier » par
  équipe (`survey_team_progress`).
- **Téléphone du superviseur** : après connexion par code, écran « Mes équipes »
  (`field_my_teams`) : pour chaque enquête qu'il encadre, ses enquêteurs, leur nombre de
  fiches et leur dernier envoi, avec un signal « Rien depuis 2 jours » / « Aucun
  envoi ». Il ne voit **jamais les réponses** ni les équipes des autres.
- **Données importées** : colonne `_supervisor` (pseudonyme du superviseur de l'équipe,
  jamais son nom), présente seulement si l'enquête a des équipes.
- **Reprise** : la migration convertit les anciennes supervisions par projet (chaque
  superviseur rejoint les enquêtes où ses enquêteurs étaient attribués ; un enquêteur
  suivi par plusieurs superviseurs va au premier), puis supprime `field_supervisions` et
  `field_progress()`.

## Alternatives écartées

- Garder la supervision par projet : un superviseur ne peut pas avoir des équipes
  différentes selon l'enquête.
- Table d'équipes nommées (`teams`) : une équipe = un superviseur dans une enquête ; un
  nom en plus n'apporte rien et complique le téléphone.
- Plusieurs équipes par enquêteur : double comptage des fiches dans le suivi.

## Conséquences

- Migration `20261225090000_survey_teams.sql`, 22 tests pgTAP (`19_survey_teams`),
  `03_field_collection` adapté ; `e2e/survey-teams-local-stack.spec.ts`.
- Un superviseur connecté **avant** cette version garde l'écran d'enquêteur jusqu'à sa
  prochaine connexion (la session locale ne connaissait pas son rôle).
- Mode serveur local (sans cloud) inchangé : pas d'équipes.
