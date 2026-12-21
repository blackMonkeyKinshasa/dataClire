# 0032 — Recensement : zones, couverture, doublons de ménages, export par zone

- **Statut** : Proposé
- **Date** : 2026-12-21
- **Décideurs** : équipe DataClira

## Contexte

Suite de l'ADR 0031 (chantier 2 du scénario « recensement des ménages de la RDC ») : la
collecte tient le volume, mais un recensement s'organise **par territoire**. Il faut
savoir, province par province puis jusqu'à la zone de dénombrement, combien de ménages
sont attendus, combien sont recensés, qui travaille où, repérer les ménages comptés deux
fois et analyser ou exporter une ville ou une province sans tout télécharger.

Ce besoin n'est pas propre au recensement : toute enquête par grappes ou par zones
(nutrition, vaccination, agriculture) a la même structure.

## Décision

1. **Découpage géographique par projet** (`geo_zones`) : un arbre de six niveaux au plus,
   nommés par le chercheur (`project_geo_levels`, ex. Province › Commune › ZD). Chaque
   zone a un code (lettres, chiffres, point, tiret) et un **chemin de codes**
   (`KN/LIM/01`) : une zone et toutes ses sous-zones se lisent avec un seul préfixe,
   servi par un index. Ménages attendus et centre (lat, lng) facultatifs. Import depuis un
   CSV lu dans le navigateur, envoyé par lots de 5 000 lignes à `import_geo_zones` ;
   réimporter met à jour sans doublon. Effacement refusé dès qu'une fiche est rangée.
2. **Zones confiées** (`survey_zone_assignments`) : une zone à n'importe quel niveau,
   pour une enquête, à une personne de terrain déjà sur l'enquête. Elle couvre toutes ses
   sous-zones. Le téléphone reçoit les zones les plus fines de son territoire
   (`field_my_zones`, 5 000 au plus).
3. **La zone voyage dans la fiche, sans changer le protocole** : le téléphone la range
   dans les réponses sous la clé réservée `_zone` (un nom de question commence toujours
   par une lettre). Elle est donc couverte par l'empreinte, ce qui empêche de la modifier
   en route. Le téléphone la fait choisir avant la première question (« Où êtes-vous ? »),
   avec recherche si la liste est longue.
4. **Vérifiée à la réception** (`ingest_submission`) : zone connue du projet → la fiche
   est rangée (`submissions.zone_id`, `zone_path`) ; zone inconnue ou hors du territoire
   de l'enquêteur → fiche **reçue, à vérifier** (`unknown_zone`, `zone_not_assigned`),
   jamais perdue. Un enquêteur sans zone confiée peut saisir dans tout le projet. Une
   correction renvoyée (ADR 0030) peut changer la zone : la couverture suit.
5. **Couverture tenue par la base** (`zone_stats`, déclencheur comme ADR 0031) et lue
   niveau par niveau par `zone_coverage` : pour chaque sous-zone, attendus (somme des
   zones les plus fines), recensés, à vérifier, dernière fiche ; plus le nombre de fiches
   sans zone. Écran : fil « Niveau supérieur », tuiles, carte de points (centres des
   zones, couleur et mot selon la couverture : couverte ≥ 95 %, partielle, faible
   < 50 %, dépassée > 110 %), tableau, affectation des enquêteurs sur chaque ligne.
6. **Doublons de ménages** (`household_duplicates`) : dans une même zone, paires de
   fiches à moins de N mètres (grille de cellules de N mètres puis distance réelle) ou
   avec les mêmes réponses clés normalisées (5 questions au plus : chef de ménage,
   adresse…). Sur une zone, ou sur l'enquête entière jusqu'à 200 000 fiches. 500 paires
   au plus. Le chercheur décide ensuite (signalement, ADR 0016).
7. **Lecture par morceaux** : l'écran « Données reçues » des grosses enquêtes (ADR 0031)
   filtre aussi par zone (chemin de codes) et par **échantillon reproductible**
   (`sample_bucket`, 0 à 99, tiré de l'identifiant : 1 %, 5 %, 10 %, 25 %). L'import
   dans un projet s'arrête de lui-même à 200 000 fiches. Les totaux nationaux restent
   ceux de la base.
8. **Export par zone** : CSV (séparateur « ; », BOM pour Excel) ou **Parquet** (colonnes
   texte, bibliothèque `hyparquet-writer`, MIT, chargée seulement au moment de
   l'export). Une colonne par niveau (codes), puis la fiche, l'enquêteur, la date, l'état
   et les réponses ; une position GPS donne deux colonnes `_lat` et `_lng`.

Sécurité : tables en lecture seule pour les membres (RLS : qui lit le projet ou ses
données) ; toute écriture passe par des fonctions qui vérifient le rôle de chercheur
(`can_manage_field`) ; couverture et doublons vérifient `can_read_submissions` ; rien
pour `anon` ; le téléphone ne lit que ses propres zones.

## Conséquences

- Positives : suivi d'un recensement par territoire sans recompter les fiches ; zone
  infalsifiable en route ; fiches hors territoire visibles au lieu d'être rejetées ;
  export d'une province sans charger le pays.
- Négatives / risques : la recherche de doublons lit les fiches de la zone (rapide à
  l'échelle d'une commune, à éviter sur une province entière) ; l'export dans le
  navigateur reste borné à 200 000 fiches (au-delà : exporter zone par zone, ou un
  export côté serveur, chantier 3) ; la carte est un nuage de points, sans fond de carte
  (aucun service externe).
- Repli : sans la migration, l'onglet « Zones » dit qu'elle manque, le téléphone ne
  propose pas de zone et les fiches se lisent comme avant.

## Alternatives écartées

- **PostGIS et polygones** : utile pour vérifier qu'un point GPS est dans sa zone, mais
  lourd à importer (fichiers de formes) et pas nécessaire pour la couverture. À
  reconsidérer si les limites officielles sont disponibles.
- **Zone comme question du questionnaire** : chaque chercheur devrait la recréer, la
  liste changerait avec chaque version et la base ne pourrait pas la vérifier.
- **Colonne `zone` dans le protocole d'envoi** : aurait demandé une nouvelle version de
  l'application terrain et des empreintes ; la clé `_zone` dans les réponses suffit.
