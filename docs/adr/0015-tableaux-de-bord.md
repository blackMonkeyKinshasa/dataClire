# 0015 — Tableaux de bord par rôle

- **Statut** : Proposé
- **Date** : 2026-12-19
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0011 (supervision)

## Contexte

Les écrans de supervision de l'ADR 0011 affichaient des tuiles et des tables sans
période, sans comparaison ni graphique, réservés au propriétaire. Les autres membres ne
voyaient rien, et la gestion de l'équipe (inviter, changer un rôle) existait dans la base
sans interface.

## Décision

- Un « Tableau de bord » ouvert à tout membre (`/app/organisation`), dont les onglets
  suivent le rôle ; une « Console de la plateforme » à onglets pour l'équipe DataClira.
- Une fonction SQL par écran (`org_dashboard`, `platform_dashboard`) qui renvoie séries
  journalières sur deux périodes, agrégats et listes, en appliquant les droits elle-même.
- Mesures choisies d'après les pratiques publiées (voir `docs/TABLEAUX-DE-BORD.md`) :
  suivi d'enquêtes de terrain, métriques SaaS, quatre signaux d'or et budget d'erreur.
- Jours actifs : une ligne par personne et par jour (`user_activity_days`), rien d'autre.
- Gestion de l'équipe et invitations dans l'interface ; chaque changement de rôle ou
  retrait est confirmé.
- Texte « qui mesure quoi, pourquoi, quelles actions » unique : `lib/monitoring/roles.ts`.

## Alternatives écartées

- Outil d'analytique tiers (PostHog, Amplitude) : envoie l'usage hors de l'Union
  européenne et ne connaît pas les fiches de collecte ; les besoins tiennent en SQL.
- Une vue par graphique : trop d'appels, et des droits à répéter partout.

## Conséquences

- Les jours actifs commencent vides : les graphiques d'activité se remplissent avec le temps.
- Les seuils des signaux par agent sont indicatifs et devront être réglables par enquête.
- Les invitations ne partent pas par e-mail : il faut prévenir la personne.
- Migration `20261220090000_dashboards.sql` à appliquer en production.
