# 0030 — Quotas de fiches et renvoi d'une fiche sans doublon

- **Statut** : Proposé
- **Date** : 2026-12-21
- **Décideurs** : équipe DataClira

## Contexte

Deux besoins de terrain :

1. Pouvoir fixer, **si on le souhaite**, un nombre de fiches attendu (quota) par superviseur
   et par enquêteur. Le superviseur doit pouvoir répartir lui-même le quota de son équipe
   entre ses enquêteurs, et ce quota d'équipe doit tenir compte de ceux des enquêteurs.
2. Pouvoir renvoyer une fiche déjà envoyée, en cas d'erreur ou d'anomalie, **sans créer de
   doublon**.

## Décision

### Quotas (mode cloud)

- Colonne `quota` (facultative, 1 à 10 millions) sur `survey_supervisors` et
  `survey_assignments`. Vide = pas de quota.
- Le chercheur (`can_manage_field`) fixe tous les quotas. Un superviseur de terrain fixe
  ceux des enquêteurs **de sa propre équipe**, depuis son téléphone. Fonction unique :
  `set_field_quota(survey, agent, quota)`.
- La somme des quotas des enquêteurs d'une équipe ne dépasse jamais le quota du
  superviseur ; on ne peut pas non plus baisser le quota du superviseur sous cette somme.
  Garanti par deux déclencheurs qui verrouillent la ligne du superviseur (`FOR UPDATE`),
  donc sans course entre deux modifications simultanées.
- Une fiche au-delà du quota **est reçue quand même** et marquée « à vérifier »
  (`over_quota` pour l'enquêteur, `team_over_quota` pour l'équipe). Aucune donnée n'est
  perdue sur le terrain ; le superviseur ou le chercheur décide.
- Le téléphone affiche « Mon quota (fiches reçues) », le superviseur voit le quota de
  l'équipe et de chaque enquêteur ; avant une nouvelle fiche au-delà du quota, une
  confirmation est demandée.

### Renvoi sans doublon (cloud et mode local)

- La fiche garde **le même identifiant** (créé par le téléphone) quand on la renvoie.
- Contenu identique à la version actuelle ou à une version antérieure (même empreinte
  sha256 recalculée par le serveur) : réponse `duplicate`, rien n'est écrit.
- Contenu corrigé par **le même auteur** : nouvelle **révision** de la même fiche. L'ancienne
  version est archivée dans `submission_revisions` (lecture : qui lit les données), la fiche
  passe « à vérifier » avec le motif `resubmitted`, `revision` + 1, `revised_at`.
- Autre auteur ou autre enquête : `conflict`. Lien public : pas de renvoi (`conflict`).
- Au plus 20 corrections par fiche (`too_many_revisions`).
- Sur le téléphone : « Renvoyer telle quelle » ou « Corriger puis renvoyer » sur une fiche
  envoyée ; une correction sans changement reprend l'empreinte déjà envoyée.

## Conséquences

- Une seule ligne par fiche dans `submissions`, quel que soit le nombre d'envois : les
  analyses et exports ne voient jamais de doublon.
- L'historique des versions reste consultable (`submission_revisions`).
- Les quotas n'existent qu'en mode cloud (équipes et superviseurs) ; le mode local gère le
  renvoi sans doublon dans son fichier (lignes de révision ajoutées, la dernière fait foi).
- Migration `20270103090000_quotas_resubmissions.sql`, tests pgTAP
  `28_quotas_resubmissions.test.sql` (45 tests) ; `03_field_collection` adapté (même
  identifiant, contenu corrigé → révision « à vérifier » au lieu d'un conflit).
