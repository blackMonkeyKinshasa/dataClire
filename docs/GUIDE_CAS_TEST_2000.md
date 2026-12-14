# Cas d’exemple : 2 000 enfants de 6 à 59 mois — guide pas à pas

Ce guide vous fait utiliser DataClira **de A à Z**, du fichier brut jusqu’au rapport et à la base propre.
À chaque étape, il dit **où cliquer**, **ce que vous devez voir** (avec les chiffres exacts) et **pourquoi**.
Si vous voyez les mêmes chiffres, l’application a bien fait son travail.

> **Données inventées.** Les 2 000 enfants n’existent pas. Le fichier a été fabriqué par un programme
> (`scripts/generate-cas-test-2000.ts`) avec des erreurs de terrain placées exprès, en nombre connu.
> Vous pouvez donc vérifier que DataClira les trouve toutes.

Durée : environ 30 minutes.

---

## 1. Les fichiers

Téléchargez-les depuis la page **Nouveau projet** (lien « Pour s’entraîner ») ou depuis le dossier
`public/samples/cas-test-2000/` du projet.

| Fichier | Ce qu’il contient | À quoi il sert |
|---|---|---|
| `depistage_2000_brut.csv` | 2 000 lignes, une par enfant mesuré (comme un export KoboToolbox) | Le fichier à nettoyer |
| `zones_sante.csv` | 12 villages, avec leur aire de santé, leur zone de santé et leur population | À **fusionner** avec le fichier brut (étape 4) |
| `corrections.csv` | 21 corrections vérifiées sur les fiches papier | À **importer** dans les corrections (étape 5) |
| `cle_des_erreurs.json` | La liste exacte des erreurs cachées (le corrigé) | Pour vérifier vous-même |

### Les colonnes du fichier brut

| Colonne | Contenu | Exemple |
|---|---|---|
| `child_id` | Identifiant de l’enfant | ENF-0862 |
| `date_enquete` | Date de la mesure | 2026-03-02 |
| `village` | Village | Kwilu-Ngongo |
| `enqueteur` | Code de l’enquêteur (E01 à E08) | E01 |
| `sexe` | M ou F (parfois écrit en toutes lettres : erreur) | F |
| `age_mois` | Âge en mois (99 = « ne sait pas ») | 21 |
| `poids_kg` | Poids en kg | 10.2 |
| `taille_cm` | Taille ou longueur en cm | 82.8 |
| `position_mesure` | couché (avant 2 ans) ou debout | couché |
| `pb_mm` | Périmètre brachial en mm (999 = « non mesuré ») | 135 |
| `oedemes` | Œdèmes bilatéraux : oui / non | non |
| `consentement` | 1 = accepté, 0 = refusé | 1 |

### Les erreurs cachées dans le fichier brut

| Erreur | Nombre | Ce que DataClira doit faire |
|---|---:|---|
| Âge saisi 99 (code « ne sait pas ») | 24 | Le vider tout seul (pas une erreur à corriger) |
| Âge hors 6–59 mois | 16 | Le signaler |
| Poids saisi en grammes (ex. 8100) | 12 | Le signaler, puis le corriger avec `corrections.csv` |
| Taille impossible (ex. 875 cm ou 19 cm) | 8 | La signaler |
| Poids non mesuré (case vide) | 8 | Rien (une case vide n’est pas une erreur) |
| PB saisi 999 (code « non mesuré ») | 20 | Le vider tout seul |
| PB saisi en cm (ex. 12.4) | 10 | Le signaler |
| PB non mesuré (case vide) | 15 | Rien |
| Consentement refusé (0) | 14 | Signaler, puis exclure la ligne |
| Sexe écrit en toutes lettres (Masculin, Garçon, Féminin, Fille) | 60 | Recoder en M / F avec `corrections.csv` |
| Identifiant avec la lettre O au lieu du chiffre 0 | 5 | Corriger avec `corrections.csv` |
| Identifiant oublié (vide) | 6 | Le signaler (et ne jamais le prendre pour un doublon) |
| Même enfant saisi deux fois (doublon) | 30 | Garder une seule ligne |
| L’enquêteur **E07** arrondit tous ses PB à 0 ou 5 | 256 mesures | Le découvrir (étape 8) |

---

## 2. Créer le projet

**Où :** menu de gauche → **Nouveau projet**.

1. **Nom du projet :** `Cas test 2000`.
2. **Type de recherche :** choisissez « Malnutrition infantile (6–59 mois) » (le type proposé par défaut est « Autre type de données »).
3. **Fichier de données :** choisissez `depistage_2000_brut.csv`.
4. Cliquez **Créer et ouvrir le workbench**.

**Ce que vous devez voir** (bande de chiffres en haut) :

| Indicateur | Valeur attendue |
|---|---|
| Observations | **2 000** — Toutes les lignes conservées |
| Variables | **18** (12 colonnes du fichier + 6 calculées : haz, waz, whz, bmiz, acaz, statut_nutri) |
| Complétude moyenne | **99 %** — Remplissage correct |
| Lignes sans anomalie | **96,7 %** — 1 933 / 2 000 |
| Anomalies ouvertes | **126** |

L’onglet **Matrice** affiche **(2000)**.

**Pourquoi 67 lignes à vérifier (2 000 − 1 933) ?**
16 âges hors 6–59 mois + 12 poids en grammes + 8 tailles impossibles + 10 PB en cm + 14 refus de consentement
+ 6 identifiants vides = **66 lignes avec une erreur placée exprès**, plus **1 enfant vraiment très maigre**
(ENF-1395, PB 97 mm, z-score PB-pour-âge −5,93 : l’OMS demande de vérifier toute valeur sous −5).

**Pourquoi 126 anomalies pour 67 lignes ?** Une même ligne peut déclencher plusieurs contrôles. Exemple :
un poids saisi 8100 est hors de la plage 3–30 kg **et** donne des z-scores de poids impossibles.

> Les 24 âges « 99 » et les 20 PB « 999 » **ne sont pas comptés** : DataClira les a reconnus comme des codes
> de non-réponse et les a vidés tout seuls. Les 30 doublons non plus : il faut ajouter la règle (étape 7).

---

## 3. Vérifier le dictionnaire

**Où :** onglet **Dictionnaire**.

DataClira a deviné le rôle et les limites de chaque colonne. Vérifiez ces lignes :

| Colonne | Type | Min / Max | Sentinelles (codes de non-réponse) |
|---|---|---|---|
| `age_mois` | numeric | 6 / 59 | **99** |
| `poids_kg` | numeric | 3 / 30 | — |
| `taille_cm` | numeric | 45 / 125 | — |
| `pb_mm` | numeric | 70 / 230 | **999** |
| `oedemes` | binary | — | — |
| `consentement` | binary | — | — |

Rien à changer ici. Si une unité était fausse (âge en années, PB en cm), c’est ici qu’on la corrige,
puis on clique **Synchroniser**.

> Un PB de 99 mm, lui, reste une vraie mesure (enfant en MAS) : seul 999 est un code.

---

## 4. Fusionner les zones de santé

**Où :** onglet **Dictionnaire** → carte **Fusionner une autre base**.

1. Cliquez **Choisir la base à ajouter** et prenez `zones_sante.csv`.
2. DataClira propose tout seul la clé **village = village**, « Lignes sans correspondance : Les garder » et
   « Colonne présente des deux côtés : Compléter les vides ». Laissez ces choix.
3. Lisez l’aperçu : **« 2 000 ligne(s) sur 2 000 retrouvée(s) · 0 sans correspondance »**,
   colonnes ajoutées : `aire_sante`, `zone_sante`, `population_6_59_mois`, `_merge`.
4. Cliquez **Fusionner**.

**Ce que vous devez voir :** « 2 000/2 000 retrouvées, +4 colonne(s) » ; **Variables : 22**.

**Pourquoi :** le fichier de terrain ne dit pas à quelle zone de santé appartient chaque village.
La fusion l’ajoute à chaque enfant, comme `merge m:1 village using zones_sante` dans Stata.
La colonne `_merge` dit, pour chaque ligne, si le village a été retrouvé (3) ou non (1).

---

## 5. Importer les corrections vérifiées

**Où :** onglet **Moteur de règles** → carte **Corrections ligne par ligne** → bouton **CSV**.

Choisissez `corrections.csv`. Le message **« 21 correction(s) importée(s). »** s’affiche.

Ce fichier contient :
- 5 identifiants corrigés (ex. `ENF-O301` → `ENF-0301`) ;
- 12 poids en grammes remplacés par la valeur en kg relevée sur la fiche (ex. ENF-0361 → 10.8) ;
- 4 recodages du sexe : Masculin → M, Garçon → M, Féminin → F, Fille → F.

**Ce que vous devez voir :** Lignes sans anomalie **97,3 % — 1 945 / 2 000**, Anomalies ouvertes **78**.
Les 12 lignes de poids ne sont plus signalées.

**Pourquoi un fichier plutôt que corriger à la main ?** Chaque correction est gardée, appliquée à chaque
nettoyage, notée dans l’Audit trail et traduite dans les scripts R / Stata / Python / SPSS
(`replace … if …` dans Stata). Rien n’est inventé : vous dites quelle ligne et quelle valeur.

---

## 6. Exclure les refus de consentement

**Où :** onglet **Moteur de règles**, dans la liste des règles, la règle **« Conformité du consentement éclairé »**.

Dans son menu d’action, choisissez **Exclure la ligne**.

**Ce que vous devez voir :** Observations **1 986 — 14 exclue(s) par les règles** ; Anomalies ouvertes **64**.
Dans l’onglet **Export**, « Incohérences éthiques ouvertes » passe à **0 cas**.

**Pourquoi :** un enfant dont le parent a refusé ne doit pas être analysé. « Signaler seulement » garderait la ligne.

---

## 7. Supprimer les doublons

**Où :** onglet **Moteur de règles** → bouton **Créer une règle**.

| Champ | Valeur |
|---|---|
| Nom | `Doublon : même enfant saisi deux fois` |
| Variable | `child_id` |
| Type de règle | Doublons |
| Action | Dédupliquer |

Cliquez **Enregistrer**.

**Ce que vous devez voir :** Observations **1 956 — 44 exclue(s) par les règles** (14 refus + 30 doublons),
Lignes sans anomalie **97,9 % — 1 915 / 1 956**, onglet **Matrice (1956)**.

**Important :** les 6 enfants **sans identifiant** ne sont **pas** pris pour des doublons (une case vide n’est
pas le même enfant). Ils restent signalés par « Champ obligatoire (child_id) ».

---

## 8. Découvrir l’enquêteur qui arrondit (formule libre + tableau croisé)

**Où :** onglet **Moteur de règles** → carte **Variables de suivi**.

1. **Nom :** `pb_arrondi`.
2. **Calcul :** Formule libre.
3. **Formule :**

   ```
   if(missing(pb_mm), NA, if(pb_mm - floor(pb_mm / 10) * 10 == 0 or pb_mm - floor(pb_mm / 10) * 10 == 5, "0 ou 5", "autre chiffre"))
   ```

   L’aperçu sous la formule indique **texte**. En clair : « si le PB manque, laisser vide ; sinon, si son dernier
   chiffre est 0 ou 5, écrire “0 ou 5”, sinon “autre chiffre” ».
4. Cliquez **Ajouter la variable**.

Puis onglet **Exploration (EDA)** → **Tableau croisé dynamique** : Lignes = `enqueteur`, Colonnes = `pb_arrondi`.

**Ce que vous devez voir :**

| Enquêteur | 0 ou 5 | autre chiffre | Manquant (PB non mesuré) |
|---|---:|---:|---:|
| E01 | 44 | 203 | 8 |
| E02 | 44 | 186 | 5 |
| E03 | 38 | 192 | 2 |
| E04 | 44 | 182 | 6 |
| E05 | 40 | 217 | 6 |
| E06 | 48 | 211 | 6 |
| **E07** | **256** | **0** | **0** |
| E08 | 40 | 176 | 2 |

(L’ordre des colonnes peut changer ; les nombres, non.)

**Comment lire :** quand on lit vraiment le ruban, environ 1 PB sur 5 finit par 0 ou 5 (16 à 20 % ici).
E07 : 100 %. Il arrondit. Ses mesures restent utilisables, mais il faut le former à nouveau.
C’est un résultat de **qualité du terrain**, à mettre dans le rapport.

---

## 9. Regarder ce qui reste à vérifier

**Où :** onglet **Matrice**. En haut : **« 41 ligne(s) à traiter sur 1 956. »** Les cases ambre sont à vérifier ;
passez la souris dessus pour lire la raison.

| Reste | Nombre | Que faire |
|---|---:|---|
| Âge hors 6–59 mois | 16 | Hors population cible : passer la règle « Âge hors population cible » à **Exclure la ligne**, ou vérifier l’âge sur la fiche |
| Taille impossible | 8 | Retrouver la vraie valeur sur la fiche (clic sur la case ambre, ou une ligne de plus dans `corrections.csv`) |
| PB en cm (ex. 12.4) | 10 | Multiplier par 10 après vérification (même méthode) |
| Identifiant vide | 6 | Retrouver l’identifiant sur la fiche |
| ENF-1395 (z-score PB-âge −5,93) | 1 | **Garder** : l’enfant est vraiment très maigre (PB 97 mm, poids 10,3 kg à 49 mois). Signaler ≠ effacer |

Ces 41 lignes sont **gardées** dans le « CSV traité » et **retirées** du « CSV conforme ».

---

## 10. Composer et exporter le rapport

**Où :** onglet **Rédacteur**.

Le rapport est déjà prérempli : titre, synthèse, chiffres clés, **fréquences du statut MAS / MAM / Normal**,
statut par sexe, histogramme du PB, complétude, dictionnaire, lecture des seuils.

1. Ajoutez un bloc **Tableau croisé** (bouton « + » de la palette) : en ligne `statut_nutri`, en colonne `zone_sante`.
2. Écrivez votre interprétation dans le paragraphe « Lecture des résultats » (voir l’étape 12).
3. Cliquez **Word** (ou PowerPoint, Excel, HTML, Imprimer / PDF). Le fichier `.docx` se télécharge.

---

## 11. Télécharger la base propre

**Où :** onglet **Export**.

| Indicateur | Valeur attendue |
|---|---|
| Lignes après pipeline | **1 956** |
| Lignes sans anomalie restante | **1 915** |
| Incohérences encore ouvertes | **41 cas** |
| Incohérences éthiques ouvertes | **0 cas** |

- **CSV traité (1956 lignes)** : toutes les lignes gardées, valeurs corrigées, y compris celles encore signalées.
- **CSV conforme (1915 lignes)** : seulement les lignes sans aucun problème restant.

Contrôles faciles dans Excel sur le CSV traité :
- `sexe` ne contient que **M** et **F** ;
- aucun identifiant ne contient la lettre O ;
- `age_mois` est vide pour les 24 codes 99, `pb_mm` vide pour les 20 codes 999 ;
- `oedemes` vaut `true` / `false` (oui / non) ;
- nouvelles colonnes : `aire_sante`, `zone_sante`, `population_6_59_mois`, `_merge`, `haz`, `waz`, `whz`,
  `bmiz`, `acaz`, `statut_nutri`, `pb_arrondi`.

---

## 12. Les résultats à trouver

### Statut nutritionnel (PB, WHZ et œdèmes, seuils OMS / CMAM)

| | CSV traité (1 956) | CSV conforme (1 915) |
|---|---:|---:|
| MAS (malnutrition aiguë sévère) | **62** (3,2 %) | **61** (3,2 %) |
| MAM (malnutrition aiguë modérée) | **232** (11,9 %) | **226** (11,8 %) |
| Normal | **1 662** (85,0 %) | **1 628** (85,0 %) |
| **MAG = MAS + MAM** | **294 (15,0 %)** | **287 (15,0 %)** |

### Par zone de santé (CSV traité)

| Zone de santé | MAS | MAM | Normal | Total |
|---|---:|---:|---:|---:|
| Kimpese | 19 | 73 | 527 | 619 |
| Luozi | 16 | 80 | 575 | 671 |
| Mbanza-Ngungu | 27 | 79 | 560 | 666 |

### Autres repères (CSV traité)

| Indicateur | Valeur |
|---|---:|
| WHZ moyen | −0,54 |
| WHZ < −2 (émaciation) | 7,4 % |
| WHZ < −3 (émaciation sévère) | 0,6 % |
| HAZ < −2 (retard de croissance) | 23,8 % |
| WAZ < −2 (insuffisance pondérale) | 15,9 % |
| Œdèmes bilatéraux | 22 enfants (tous classés MAS) |

**Lecture :**
- **15,0 %** des enfants relèvent d’une prise en charge (MAS ou MAM selon le PB, le WHZ ou les œdèmes) :
  c’est le nombre à utiliser pour prévoir les places en programme CMAM.
- L’émaciation au sens strict de l’OMS (WHZ < −2) est de **7,4 %** : niveau « moyen » selon l’échelle
  OMS / UNICEF 2018 (5 à moins de 10 %). La différence avec 15,0 % vient du PB, qui repère d’autres enfants
  que le WHZ : c’est habituel.
- **Mbanza-Ngungu** compte le plus de MAS (27).
- Le retard de croissance (HAZ < −2) touche près d’un enfant sur quatre (23,8 %).

---

## 13. Pour aller plus loin

- **Traducteur code :** le même nettoyage en R, Stata, Python ou SPSS. Téléchargez `data_raw.csv` et le script,
  lancez-le dans le même dossier : vous retrouvez la base propre.
- **z-scores comme Stata :** dans la liste des variables calculées, passez `who_zscore` de « OMS anthro »
  à « zscore06 (Stata) » pour obtenir les mêmes chiffres que la commande `zscore06`.
- **Audit trail :** chaque étape ci-dessus y est notée avec sa date. C’est la preuve de votre méthode.

---

## Récapitulatif des chiffres

| Étape | Observations | Lignes sans anomalie | Anomalies ouvertes |
|---|---:|---:|---:|
| 2. Import | 2 000 | 1 933 (96,7 %) | 126 |
| 4. Fusion | 2 000 | 1 933 (96,7 %) | 126 |
| 5. Corrections | 2 000 | 1 945 (97,3 %) | 78 |
| 6. Refus exclus | 1 986 | 1 945 | 64 |
| 7. Doublons supprimés | 1 956 | 1 915 (97,9 %) | 64 |

Ces chiffres sont vérifiés automatiquement à chaque modification de DataClira (test `e2e/cas-test-2000.spec.ts`).
