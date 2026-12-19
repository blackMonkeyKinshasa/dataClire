# 0014 — Vérification des organisations

- **Statut** : Proposé
- **Date** : 2026-12-19
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : —

## Contexte

Les publications (ADR 0013) sont lisibles sans compte. Le nom de l'éditeur est celui
de l'organisation, choisi librement à sa création : rien n'empêche une équipe de
s'appeler comme une université ou un ministère. Les lecteurs ont besoin de savoir
quels rapports viennent vraiment de la structure annoncée, et les structures
sérieuses ont intérêt à le montrer.

## Décision

- Une organisation **d'équipe** (pas un espace personnel) peut demander sa vérification.
  Propriétaire ou administrateur seulement (`request_org_verification`) : nom légal, type,
  pays, n° d'enregistrement, site officiel, e-mail de contact, fonction, lien de preuve.
  Une seule demande en cours, au plus 3 par semaine. Ces informations ne sont lues que
  par l'organisation et l'équipe DataClira ; elles ne sont jamais publiées.
- L'équipe DataClira (`platform_admins` support, double authentification) approuve ou
  refuse **avec un motif** lu par l'organisation (`platform_review_org_verification`),
  et peut retirer un badge avec motif (`platform_revoke_org_verification`). Tout est
  journalisé dans `platform_audit_logs`.
- Vérifiée = `organizations.verified_at` non nul, écrit seulement par ces fonctions.
  **Renommer** une organisation vérifiée retire la vérification (déclencheur) : le
  nom contrôlé ne peut pas être remplacé par un autre sous le même badge.
- Publications : `publications.publisher_verified` est recopié par la base (à la création
  et à chaque changement de vérification, y compris sur les rapports déjà en ligne),
  lisible sans compte, non modifiable par le client. Badge sur les cartes et la page du
  rapport, encart « Publié par une organisation vérifiée », filtre « seulement les
  organisations vérifiées ».
- Incitation : carte « Vérification de l'organisation » dans Supervision (ce que la
  vérification apporte, formulaire, état, motif d'un refus) et rappel dans la fenêtre
  « Publier » quand l'organisation n'est pas vérifiée.

## Alternatives écartées

- **Vérification automatique par domaine d'e-mail** : utile comme indice, mais un domaine
  ne prouve ni le nom légal ni le droit de parler au nom de la structure. Gardée comme
  repère pour l'examen (e-mail de contact au domaine de la structure).
- **Dépôt de documents (statuts, agrément)** : demande un stockage de pièces sensibles,
  leur conservation et leur purge. Reporté ; un lien vers un registre public ou la page
  officielle suffit pour commencer.
- **Badge par personne** : l'enjeu est l'éditeur des publications, c'est-à-dire l'organisation.

## Conséquences

- Le badge engage l'équipe DataClira : examen humain, motifs écrits, retrait possible.
- Une file d'examen à tenir (console `/admin`, section « Vérification des organisations »).
- À surveiller : délai d'examen, demandes répétées, signalements sur une organisation vérifiée.
