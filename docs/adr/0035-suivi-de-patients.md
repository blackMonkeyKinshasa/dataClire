# 0035 — Suivi de patients (et de toute cohorte) : dossiers, visites, évolution

- **Statut** : Proposé
- **Date** : 2026-12-29
- **Décideurs** : équipe Moko

## Contexte

Un client mène une étude sur le diabète. Il a déjà des patients et des mesures dans un
fichier Excel. Il veut les importer, puis faire revoir chaque patient régulièrement par ses
infirmières (les « enquêteurs » de Moko) et suivre l'évolution des patients. Jusqu'ici
une fiche était un événement isolé : rien ne reliait deux visites d'un même patient.

Le besoin vaut pour toute étude longitudinale : cohorte, essai clinique, suivi
nutritionnel, panel de ménages.

## Décision

1. **Enquête de suivi** (`surveys.follow_up`, `follow_up_days`, `follow_up_keys`). Le
   chercheur active le suivi sur une enquête. Il fixe le rythme des visites en jours et
   choisit jusqu'à six variables suivies (des noms de questions). Ces réglages se changent
   par `set_follow_up`.
2. **Dossiers** (`follow_up_cases`). Chaque dossier a :
   - un code unique dans l'enquête et un nom ;
   - ses données de départ (`attributes` : sexe, âge, type de diabète…) ;
   - une infirmière responsable (null : toute l'équipe) ;
   - un état (actif ou clos) et une date d'entrée.

   Les dossiers sont importés par lots de 5 000 avec `import_follow_up_cases`. Un
   réimport met à jour sans créer de doublon.
3. **Visites passées** (`case_visits`). L'historique d'avant Moko est importé avec
   `import_case_visits` (code, date, valeurs). Réimporter la même visite ne l'ajoute pas
   deux fois. Un code inconnu est renvoyé au chercheur, jamais créé à cette étape.
4. **Un seul fichier**, Excel ou CSV, lu dans le navigateur (`parseFollowUpRows`), avec
   une ligne par patient ou une ligne par visite. Moko reconnaît :
   - le code, le nom, l'infirmière (par son nom) et la date d'entrée ;
   - la date de visite (ISO, JJ/MM/AAAA ou date Excel) ;
   - toute colonne qui porte le nom d'une question : elle devient une valeur de visite ;
   - toutes les autres colonnes : elles deviennent des données de départ.

   Un aperçu montre le rôle donné à chaque colonne avant l'import.
5. **Le patient voyage dans la fiche**, sans changer le protocole d'envoi. Comme `_zone`
   (ADR 0032), il est rangé sous des clés réservées, protégées par l'empreinte :
   - `_case` : le patient de la visite ;
   - `_case_code` et `_case_label` : en plus, pour un nouveau patient inscrit sur le
     téléphone. La base crée alors le dossier, rattaché à l'infirmière.

   Le téléphone fait choisir le patient avant la première question. Il propose ses patients
   et ceux sans responsable, avec la dernière visite, les dernières valeurs suivies et les
   retards. Il garde aussi les patients inscrits hors réseau.
6. **Vérification à la réception** (`submission_case` dans `ingest_submission`). La fiche
   est rangée dans son dossier (`submissions.case_id`). Elle est reçue « à vérifier »,
   jamais perdue, dans ces cas :

   | Cas | Indice |
   | --- | --- |
   | Patient manquant | `case_missing` |
   | Patient inconnu | `unknown_case` |
   | Dossier clos | `case_closed` |
   | Patient d'une autre infirmière | `case_not_assigned` |
   | Code de nouveau patient déjà pris | `case_code_exists` |

   Le dossier n'est vérifié que pour une fiche que l'envoi a le droit d'écrire. Une fiche
   d'une autre personne ne peut donc pas être déplacée.
7. **Lecture** (analyste et plus) :
   - `follow_up_overview` : liste des dossiers, nombre de visites, dernière visite,
     première et dernière valeur suivie ;
   - `case_timeline` : historique d'un dossier, visites importées et reçues ;
   - `follow_up_series` : séries de la cohorte.

   L'écran « Suivi » de l'enquête montre :
   - des tuiles : patients suivis, en retard, à voir cette semaine, visites ;
   - l'évolution : moyenne de la cohorte par mois de suivi, sans tracer un mois suivi par
     moins de 3 patients, plus le nombre de patients en baisse, stables ou en hausse,
     avec un tableau ;
   - la liste des patients : recherche, filtres, réaffectation, export CSV ;
   - la fiche de chaque patient : courbe et historique, clore ou supprimer.

   Les données reçues gagnent une colonne `_patient` pour l'analyse longitudinale.

Sécurité :
- Données de santé : lecture réservée à `can_read_submissions` (analyste et plus).
- Écriture uniquement par des fonctions réservées au chercheur (`can_manage_field`).
- Le téléphone ne lit que ses dossiers, par `field_my_cases`, et ne lit pas les tables.
- Rien n'est accessible à `anon`.
- Un dossier qui a des visites reçues ne peut pas être supprimé, seulement clos.

## Conséquences

- Positives :
  - le fichier existant du client est repris tel quel ;
  - les visites sont rattachées sans erreur de saisie de l'identifiant ;
  - les retards se voient d'un coup d'œil ;
  - l'évolution se lit sans exporter ;
  - le mécanisme sert à toute étude longitudinale.
- Négatives / risques :
  - le téléphone ne connaît les patients qu'à la dernière synchronisation ;
  - l'évolution est une moyenne descriptive, sans modèle statistique : les analyses
    mixtes se font après import dans un projet, avec la colonne `_patient` ;
  - les écrans sont prévus pour 20 000 dossiers par enquête au plus.
- Repli : sans la migration, l'onglet « Suivi » dit qu'elle manque et le téléphone ne
  propose pas de patient.
- Mode local, avec le serveur de collecte du chercheur : pas de suivi (cloud seulement,
  comme les zones et les équipes).

## Alternatives écartées

- **Identifiant du patient comme question du questionnaire** : fautes de frappe, aucun
  rappel des visites passées, aucune vérification par la base.
- **Une table par visite et par variable** : trop rigide ; les visites gardent la forme
  des fiches (réponses JSON), donc le questionnaire peut évoluer.

## En pause (29/12)

Fonction masquée tant que `NEXT_PUBLIC_FOLLOW_UP_ENABLED` n'est pas `true` : onglet « Suivi », choix du patient sur le téléphone, fiche FAQ. La migration reste appliquée ; aucune enquête ne peut être passée en suivi depuis l'interface pendant la pause.
