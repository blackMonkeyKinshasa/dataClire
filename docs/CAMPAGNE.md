# Conduire une campagne à grande échelle

Guide pour une collecte de plusieurs millions de fiches (recensement, enquête nationale) :
dimensionnement de Supabase, sauvegardes, déploiement par vagues, surveillance, et test de
charge. Décisions : ADR 0031 (grand volume), 0032 (zones), 0033 (conduite de campagne).

## 1. Ordres de grandeur

Exemple de référence : recensement des ménages de la RDC.

| Mesure | Valeur |
| --- | --- |
| Fiches | 20 millions en 30 jours |
| Téléphones | 80 000 à 100 000 |
| Débit moyen | 20 M / (30 j × 10 h) ≈ **19 fiches/s** |
| Pointe (soir, retour de réseau) | 10 à 15 fois la moyenne : **200 à 300 fiches/s** |
| Taille en base | ≈ 1,3 Ko par fiche avec index → **25 à 30 Go** (mesuré : 20 M = 25 Go) |
| Photos | 400 Ko au plus par photo (compressées) → à prévoir à part dans Storage |

## 2. Dimensionnement de Supabase

| Poste | Réglage conseillé | Pourquoi |
| --- | --- | --- |
| Offre | Pro ou Team | Sauvegardes, PITR, réplica, plafonds relevés. |
| Calcul | **Large** pour la pilote, **XL** pour le national (passer d'une taille à l'autre redémarre la base : quelques minutes, hors heures de collecte) | Le test local tient 1 000 fiches/s sur 4 processeurs ; XL donne de la marge pour les lectures des chercheurs. |
| Disque | 50 Go au départ, croissance automatique ; IOPS relevés si l'écriture plafonne | 25 Go de fiches + index + journaux (WAL). |
| Connexions | Les téléphones passent par l'API (PostgREST) : pas de connexion directe à la base ; le pool de PostgREST suit la taille de calcul. | Jamais de connexion Postgres directe depuis le téléphone. |
| Réplica de lecture | 1 réplica à partir de la vague nationale (exige au moins la taille Small et Postgres 15+). Tableaux de bord et exports lourds peuvent y lire. | Les écritures restent sur la base principale ; le réplica a un léger retard, sans gêne pour un suivi. |
| Sauvegardes | **PITR 7 jours** pendant toute la campagne (restauration à la seconde, perte maximale ≈ 2 minutes de journaux) | Les sauvegardes quotidiennes peuvent faire perdre une journée de collecte. |
| CAPTCHA | Activé sur la connexion et les sessions anonymes (ADR 0029) | Protège la connexion par code. |

Les téléphones gardent toutes les fiches tant que le serveur n'a pas accusé réception :
une panne ou une restauration ne perd rien côté terrain, les fiches repartent au prochain envoi
(l'identifiant de chaque fiche empêche les doublons).

## 3. Protections en place

- **Limite par enquêteur** : 200 fiches par minute et par personne de terrain ; au-delà, le lot
  entier est refusé (HTTP 429) et rien n'est compté. Les membres de l'organisation (import de
  sauvegarde) ne sont pas limités.
- **Connexion par code** : 8 échecs par session, 300 par adresse IP en 15 minutes (un réseau
  mobile partage une adresse entre des milliers de téléphones).
- **Envoi étalé** : mise à jour automatique toutes les 1 à 3 minutes tirées au hasard, attente de
  2 à 30 s au retour du réseau, nouvel essai après 30 s, 1, 2, 4… jusqu'à 15 minutes quand le
  serveur est occupé.
- **Photos** : réduites sur le téléphone (1 600 px, JPEG, 400 Ko visés).
- **Lectures** : synthèses tenues par la base (`submission_stats`, `zone_stats`), pages de 50 fiches,
  filtres zone et échantillon, export par zone (ADR 0031, 0032).

## 4. Déploiement par vagues

| Vague | Étendue | Durée | Passer à la suivante si… |
| --- | --- | --- | --- |
| 0 — Essai | 1 commune, 20 à 50 enquêteurs | 3 jours | Aucune fiche perdue ; questionnaire stable ; formulaires et zones validés. |
| 1 — Pilote | 1 province (≈ 4 % du pays) | 1 semaine | Indicateurs du § 5 au vert ; taux « à vérifier » < 5 %. |
| 2 — 10 % | 3 à 4 provinces | 1 semaine | Pointe du soir absorbée sans 429 au-delà de 1 % des envois. |
| 3 — 50 % | Moitié des provinces | 1 semaine | Calcul monté en XL, réplica en place, PITR actif. |
| 4 — National | Toutes les provinces | reste de la campagne | — |

Entre deux vagues : publier une nouvelle version du questionnaire seulement si nécessaire (les
fiches gardent leur version), importer les zones de la vague suivante, confier les zones aux
enquêteurs, distribuer les codes d'accès.

## 5. Surveillance pendant la collecte

| Indicateur | Où le voir | Vert | Agir si… |
| --- | --- | --- | --- |
| Processeur de la base | Supabase, rapports de la base | < 60 % | > 80 % pendant 15 min : monter d'une taille de calcul. |
| Disque | Supabase, infrastructure | < 70 % | > 80 % : agrandir. |
| Refus « serveur occupé » (429) | Journaux de l'API | < 1 % des envois | > 5 % : chercher un téléphone emballé (même enquêteur) ; sinon monter le calcul. |
| Fiches reçues par heure | Tableau de bord de l'organisation | Proche du prévu | Chute brutale : panne réseau régionale ou de l'API. |
| Fiches « à vérifier » | Onglet Fiches, filtre « à vérifier » | < 5 % | Hausse soudaine : zone mal confiée, questionnaire ambigu. |
| Couverture par zone | Onglet Zones | Progression régulière | Zone à 0 % après 3 jours : équipe à relancer. |
| Retard du réplica | Supabase, infrastructure | < 10 s | > 60 s : lectures lourdes à renvoyer vers la base principale ou à différer. |

## 6. Test de charge local

Script `scripts/load/write-load.mjs` : téléphones simulés qui envoient des lots à
`receive_submissions` par HTTP, à débit fixe, avec en option deux chercheurs qui relisent la
synthèse et la couverture. **Pile locale seulement** : le script refuse toute autre adresse.

```bash
bash scripts/supabase-native/start.sh
set -a && . .supabase-native/env.local && set +a
node scripts/load/write-load.mjs --rate 300 --batch 10 --seconds 60 --agents 1000 --readers 2
```

Préparation : une enquête publiée et ses personnes de terrain (`--survey`, `--owner` pour le
lecteur). Pour remplir la base, les fiches peuvent être chargées en masse en SQL, puis les
synthèses reconstruites (`submission_stats`, `zone_stats`).

### Résultats (22/12/2026, conteneur 4 processeurs, Postgres 17 local)

Base remplie à **20 041 094 fiches (25 Go)**, 5 486 zones (26 provinces, 260 communes, 5 200
zones de dénombrement), 2 000 enquêteurs.

| Essai | Débit tenu | Latence d'un lot de 10 (p50 / p95 / p99) | Erreurs |
| --- | --- | --- | --- |
| 300 fiches/s, 60 s, 1 000 téléphones, 2 lecteurs | 300 /s (18 000 fiches) | 24 / 35 / 235 ms | 0 |
| 1 000 fiches/s, 30 s, 2 000 téléphones | 999 /s | 23 / 285 / 1 244 ms | 0 |
| 2 000 fiches/s, 30 s, 2 000 téléphones | 1 986 /s | 100 / 1 892 / 3 658 ms | 0 (saturation) |
| 1 téléphone emballé, 50 fiches/s | 200 fiches puis refus | — | 429 × 12 (attendu) |

Lectures pendant la charge à 300 fiches/s : synthèse de l'enquête p95 146 ms, couverture
p95 93 ms.

Lectures à 20 M (hors charge) :

| Lecture | Durée |
| --- | --- |
| Synthèse de l'enquête | 96 ms (33 s avant correction, voir ci-dessous) |
| Couverture, niveau national / une province | 90 / 24 ms |
| Page de 50 fiches, la plus récente / filtre échantillon 1 % | 10 / 12 ms |
| Page de 50 fiches d'une commune | 140 ms (3,8 s à froid) |
| Doublons d'une zone de dénombrement / d'une commune | 1,1 s / 0,9 s |
| Tableau de bord de l'organisation (2 000 enquêteurs) | 1,6 s |

Correction issue du test : la règle d'accès de la synthèse vérifiait le droit de lecture sur
chacune des 58 000 lignes (2 000 enquêteurs × 30 jours). `survey_submission_summary` et
`project_submission_counts` vérifient désormais le droit une seule fois (migration
`20270106090000_campaign.sql`).

Deuxième correction : la clé `submissions.zone_id → geo_zones` n'avait pas d'index ; supprimer les
5 486 zones (projet supprimé, `clear_geo_zones`) parcourait toute la table une fois par zone
(arrêté après 18 minutes). Index `submissions_zone_id_idx` ajouté : 12 s.

À garder en tête : un test local ne remplace pas un essai sur l'infrastructure réelle (réseau,
disque, CAPTCHA). Avant la vague 2, refaire un essai de quelques minutes sur un projet Supabase
de préproduction de même taille.
