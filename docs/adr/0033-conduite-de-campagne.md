# 0033 — Conduite d'une campagne à grande échelle

- **Statut** : Proposé
- **Date** : 2026-12-22
- **Décideurs** : équipe DataClira

## Contexte

Chantier 3 du scénario « recensement des ménages de la RDC » (ADR 0031, 0032) :
20 millions de fiches en un mois, 80 000 à 100 000 téléphones, des pointes le soir.
Une fois l'écriture et la lecture tenues, restent les risques de conduite :

- limites comptées **par adresse IP** : derrière le réseau d'un opérateur mobile, des
  milliers de téléphones partagent une adresse (CGNAT) ; la limite de connexion
  (30 échecs par IP en 15 min, ADR 0029) pouvait bloquer une ville entière ;
- **vagues synchronisées** : à la fin de la journée, ou au retour d'une antenne, tous
  les téléphones contactent le serveur à la même seconde ; la mise à jour automatique
  partait toutes les 60 s pile ;
- aucune protection contre un téléphone (ou un script) qui envoie sans fin ;
- photos des reçus déposées en pleine taille par le chercheur ;
- dimensionnement, réplica de lecture, sauvegardes et déploiement progressif non décrits.

## Décision

1. **Limite d'envoi par personne de terrain** (`field_send_admit`) : fenêtre d'une
   minute, 200 fiches au plus, comptée sur la ligne de l'enquêteur (un seul `update` par
   lot, qui note aussi la dernière activité). Au-delà, le lot entier est refusé avec le
   code `PT429` (HTTP 429) : rien n'est enregistré ni compté, le téléphone garde ses
   fiches. Les membres de l'organisation (import de sauvegarde) ne sont pas limités.
2. **Connexion par code** : 8 échecs par session (inchangé, session anonyme protégée par
   CAPTCHA) et **300** par adresse IP en 15 minutes (au lieu de 30).
3. **Envoi étalé sur le téléphone** (`lib/collect/client/pacing.ts`) : mise à jour
   automatique toutes les 1 à 3 minutes tirées au hasard (au lieu de 60 s pile) ; au
   retour du réseau, attente de 2 à 30 secondes ; serveur occupé (429) → nouvel essai
   automatique après 30 s, 1 min, 2 min… jusqu'à 15 min, avec une gigue de ± 50 %, et
   message clair (« les fiches restent sur le téléphone »).
4. **Photos compressées** : reçus réduits en JPEG (1 600 px, qualité 0,75 → 0,45) visant
   400 Ko, sur le téléphone comme pour le chercheur (un PDF part tel quel).
5. **Guide de campagne** (`docs/CAMPAGNE.md`) : dimensionnement Supabase, réplica de
   lecture, sauvegardes à la seconde (PITR), déploiement par vagues, seuils de
   surveillance, et test de charge local (`scripts/load/write-load.mjs`, pile locale
   seulement : il refuse toute autre adresse).
6. **Synthèse lue sans règle ligne à ligne** : à 20 millions de fiches, la règle d'accès de
   `submission_stats` vérifiait le droit sur chacune des 58 000 lignes de l'enquête (33 s).
   `survey_submission_summary` et `project_submission_counts` deviennent des fonctions
   sécurisées qui vérifient le droit une fois (96 ms) ; sans droit, rien n'est renvoyé.
   Index ajouté sur `submissions.zone_id` (clé vers les zones) : supprimer les zones d'un
   projet ne parcourt plus toute la table une fois par zone.

## Conséquences

- Un enquêteur honnête n'atteint jamais la limite (une file de 50 fiches hors ligne part
  en un envoi) ; un téléphone détourné ne peut pas dépasser 200 fiches par minute.
- Les retours du réseau et les erreurs se répartissent dans le temps au lieu de former
  des pics.
- Mesuré en local sur 20 millions de fiches : 300 fiches/s tenues (p95 35 ms), 2 000 /s sans
  perte (saturation de 4 processeurs) ; détails dans le guide. Ce test
  ne remplace pas un essai sur l'infrastructure réelle avant la campagne.
- Migration `20270106090000_campaign.sql` ; sans elle, l'envoi marche comme avant (pas
  de limite par enquêteur).

## Alternatives écartées

- Limite par adresse IP pour l'envoi : bloquerait les réseaux mobiles partagés.
- File d'attente externe (Kafka, SQS) devant la base : inutile au débit visé, mesuré en
  local ; à reconsidérer au-delà de plusieurs milliers de fiches par seconde.
- Envoi automatique en arrière-plan sans geste de l'enquêteur : écarté (ADR 0010),
  l'enquêteur garde la main ; seule la reprise après « serveur occupé » est automatique.
