# Recette DataClira : feuille de route des tests

Cette feuille de route sert à tester **tout le parcours utilisateur** à la main, du visiteur
jusqu'au rapport final, en passant par la collecte sur le terrain, l'organisation et le budget.

**Mode d'emploi**
- Cochez `[x]` chaque case qui marche comme décrit.
- Quand quelque chose ne marche pas, laissez la case vide et remplissez une **fiche d'anomalie** (modèle en fin de document).
- Suivez les phases dans l'ordre : chacune prépare la suivante (comptes, projet, enquête…).
- Priorité : **P0** = bloquant (le parcours s'arrête), **P1** = important, **P2** = confort.
- Données : uniquement les **jeux inventés** de `public/samples/` (jamais de vraies données de terrain : le dépôt est public).

## Vue d'ensemble

| Phase | Sujet | Priorité | Durée estimée |
|---|---|---|---|
| 0 | Préparation (comptes, appareils, fichiers) | P0 | 20 min |
| 1 | Visiteur : site public | P1 | 15 min |
| 2 | Essai sans compte | P1 | 15 min |
| 3 | Connexion et profil | P0 | 15 min |
| 4 | Projet et sources de données | P0 | 30 min |
| 5 | Comprendre : exploration et dictionnaire | P0 | 30 min |
| 6 | Nettoyer : règles et matrice | P0 | 45 min |
| 7 | Livrer : rapport, export, scripts, audit | P0 | 45 min |
| 8 | Enregistrement cloud / local | P0 | 20 min |
| 9 | Collecte : côté chercheur | P0 | 60 min |
| 10 | Collecte : téléphone de l'enquêteur | P0 | 60 min |
| 11 | Collecte : téléphone du superviseur | P1 | 30 min |
| 12 | Collecte : suivi, qualité, corrections | P0 | 40 min |
| 13 | Organisation et équipe | P1 | 30 min |
| 14 | Budget et finances | P1 | 45 min |
| 15 | Publications et partage | P1 | 30 min |
| 16 | Notifications, assistance, FAQ | P2 | 20 min |
| 17 | Console d'administration (équipe DataClira) | P1 | 20 min |
| 18 | Contrôles transversaux (langue, thème, mobile, accessibilité) | P1 | 40 min |
| 19 | Sécurité et cloisonnement | P0 | 30 min |

Total : environ 10 heures, à répartir sur 2 ou 3 jours. Ordre conseillé : jour 1 phases 0 à 8,
jour 2 phases 9 à 12, jour 3 phases 13 à 19.

---

## Phase 0 : préparation

**Comptes** (des adresses e-mail que vous contrôlez)
- [ ] Compte **A** : chercheur, propriétaire de l'organisation de test
- [ ] Compte **B** : collègue invité dans l'organisation (rôles à faire varier)
- [ ] Compte **C** : personne extérieure, sans lien avec l'organisation (tests de cloisonnement)
- [ ] Accès à la console `/admin` (compte de l'équipe DataClira, double authentification)

**Appareils**
- [ ] Un ordinateur avec deux navigateurs (par exemple Chrome et Firefox), dont un en navigation privée
- [ ] Un téléphone Android et, si possible, un iPhone (enquêteur)
- [ ] Un deuxième téléphone (superviseur), ou le même dans un autre navigateur
- [ ] Une tablette (facultatif)

**Fichiers d'essai** (`public/samples/`, aussi téléchargeables depuis « Nouveau projet »)
- [ ] `cas-test-2000/depistage_2000_brut.csv`, `zones_sante.csv`, `corrections.csv`, `cle_des_erreurs.json`
- [ ] `depistage_nutrition.csv`, `kobo_wave1.csv`
- [ ] Un CSV enregistré depuis Excel en français (accents, apostrophes), pour l'encodage
- [ ] Un formulaire XLSForm (ODK / Kobo) avec quelques questions, dont une photo et une signature
- [ ] Un petit fichier CSV de zones géographiques (pour le recensement)
- [ ] Un PDF et une photo de reçu (pour le budget)

---

## Phase 1 : visiteur (site public)

- [ ] **P1** L'accueil s'affiche : titre, « Créer un compte », « Se connecter », logos des organisations vérifiées, dernières publications
- [ ] **P1** Le texte présente DataClira pour **toutes les recherches** (pas seulement la nutrition)
- [ ] **P2** Le pied de page affiche contact, réseaux et liens
- [ ] **P1** `/publications` : liste, recherche par titre, auteur, organisation ou discipline (sans tenir compte des accents ni des majuscules), filtre « organisations vérifiées »
- [ ] **P1** Une publication s'ouvre et le PDF se lit dans la page ; le **téléchargement** demande de se connecter
- [ ] **P2** `/confidentialite` et `/conditions` s'ouvrent depuis l'en-tête
- [ ] **P2** Sur téléphone : menu du site, bouton Retour, rien ne dépasse la largeur de l'écran

## Phase 2 : essai sans compte

- [ ] **P1** On entre dans le studio sans compte ; le projet démo est disponible
- [ ] **P1** Un projet créé sans fichier est vide ; l'import se fait ensuite depuis le projet
- [ ] **P1** On peut créer **un seul** projet en plus du projet démo (le deuxième est refusé avec une explication)
- [ ] **P1** La collecte terrain et la supervision indiquent qu'il faut un compte
- [ ] **P1** Après inscription, le projet créé pendant l'essai est **toujours là**

## Phase 3 : connexion et profil

- [ ] **P0** `/login` : connexion par **code reçu par e-mail** (`/signup` renvoie vers la même page)
- [ ] **P1** Connexion avec **Google**
- [ ] **P2** La protection anti-robot (hCaptcha) ne gêne pas une connexion normale
- [ ] **P0** Premier passage : page `/bienvenue` (nom, institution, discipline, téléphone, pays / province / ville pré-remplis)
- [ ] **P1** Page **Compte** (clic sur le nom ou l'avatar) : modifier les infos, choisir le pays dans la liste
- [ ] **P1** Déconnexion puis reconnexion : on retrouve ses projets
- [ ] **P1** Après connexion depuis un lien du type `/login?next=…`, on arrive sur la bonne page, jamais sur un site extérieur

## Phase 4 : projet et sources de données

**Création**
- [ ] **P0** « Nouveau projet » : le type proposé par défaut est **neutre** (« Autre »), nom par défaut « Mon projet de recherche »
- [ ] **P1** Les cinq types existent : nutrition, essai clinique, enquête, laboratoire, autre ; le type change les moteurs recommandés
- [ ] **P1** Choix **cloud ou local** à la création
- [ ] **P1** Le guide de démarrage s'affiche et se suit pas à pas
- [ ] **P1** Modifier ensuite le **nom** et le **type** du projet (réglages du projet)

**Import de fichier**
- [ ] **P0** Import de `depistage_2000_brut.csv` (type nutrition) : 2 000 lignes, colonnes reconnues
- [ ] **P1** Import d'un fichier Excel (.xlsx)
- [ ] **P1** CSV d'Excel en français (Windows-1252) et « Texte Unicode » (UTF-16) : les accents restent corrects
- [ ] **P1** **Fusion** avec `zones_sante.csv` (aire et zone de santé ajoutées à chaque ligne)
- [ ] **P1** Import des **corrections** `corrections.csv`
- [ ] **P2** Onglet **Sources** : changer ou recharger la source

**KoboToolbox / ODK Central**
- [ ] **P1** Connecter un compte Kobo ou ODK (jeton enregistré chiffré, jamais réaffiché)
- [ ] **P1** Importer un formulaire et ses données, puis **synchroniser** les nouvelles fiches

## Phase 5 : comprendre (exploration et dictionnaire)

**Exploration (EDA)**
- [ ] **P0** Chiffres clés (observations, variables, complétude…) ; on choisit les indicateurs affichés
- [ ] **P1** Matrice de complétude : 8 variables d'abord, « Afficher les autres », bloc **repliable** dont l'état est gardé
- [ ] **P1** Graphiques par variable avec leur **interprétation automatique**
- [ ] **P2** Ctrl+F trouve un texte dans un bloc **replié** et l'ouvre

**Dictionnaire**
- [ ] **P0** Renommer une variable, changer son type, son unité, son libellé
- [ ] **P1** **Supprimer** une variable (avec confirmation)
- [ ] **P1** **Regrouper** des réponses (par exemple « Féminin » et « F » en « F »)
- [ ] **P1** **Réunir** plusieurs colonnes en une, avec suppression des anciennes
- [ ] **P1** Créer une variable par **formule**
- [ ] **P1** **Transformer** une colonne (grammes en kg, mm en cm) d'un clic
- [ ] **P1** Choisir les colonnes gardées dans le rapport et la base propre

## Phase 6 : nettoyer (règles et matrice)

**Moteur de règles**
- [ ] **P0** Les règles proposées correspondent au type du projet ; on les active ou désactive
- [ ] **P0** Projet nutrition : z-scores OMS 2006 calculés, drapeaux OMS, classement CMAM
- [ ] **P1** Mode de calcul **zscore06** (comme Stata) : mêmes résultats que le corrigé du guide
- [ ] **P1** Codes spéciaux (99 « ne sait pas », 999 « non mesuré ») traités comme manquants
- [ ] **P0** Le nombre d'anomalies trouvées correspond à `cle_des_erreurs.json` (voir `docs/GUIDE_CAS_TEST_2000.md`)

**Matrice (grille de données)**
- [ ] **P0** Parcourir le tableau ; les cellules en anomalie sont signalées, avec une bulle d'explication au survol
- [ ] **P0** **Corriger** une cellule à la main
- [ ] **P1** Actions sur une anomalie : mettre en manquant, exclure la ligne, estimer la valeur
- [ ] **P1** Le compteur de lignes exclues est juste
- [ ] **P1** Noms de colonnes longs : « … » puis nom complet au survol
- [ ] **P0** **Annuler** une modification (Ctrl+Z ou bouton) et la refaire

## Phase 7 : livrer (rapport, export, scripts, audit)

**Rédacteur de rapport**
- [ ] **P0** Ajouter, retirer et réordonner des blocs ; aperçu du rapport
- [ ] **P1** Menu **Graphiques** : complétude, histogramme, fréquences, tableau croisé, boîtes à moustaches, barres 100 %, moyennes et IC 95 %, nuage de points, courbe dans le temps, pyramide des âges, carte GPS, corrélations, z-scores, Kaplan-Meier
- [ ] **P1** Chaque graphique : choix des variables, « Utilisation et limites », message clair quand les données ne suffisent pas
- [ ] **P1** Carte GPS : l'avertissement de confidentialité s'affiche, l'arrondi se règle
- [ ] **P0** Export **Word**, **PowerPoint**, **Excel** et **PDF** : les fichiers s'ouvrent, graphiques présents
- [ ] **P1** Rapport des données aberrantes **par identifiant et par enquêteur**

**Export et scripts**
- [ ] **P0** Télécharger la base nettoyée en **CSV** et en **Excel**, avec les seules colonnes choisies
- [ ] **P1** **Traducteur code** : scripts R, Python, Stata et SPSS générés ; un script lancé dans son logiciel donne la même base
- [ ] **P0** **Audit trail** : chaque modification est listée (qui, quand, avant, après) ; annuler depuis l'audit
- [ ] **P1** Export du rapport d'audit

## Phase 8 : enregistrement cloud / local

- [ ] **P0** L'état d'enregistrement est affiché (« Enregistré dans le cloud », « En attente d'envoi », « Sur cet appareil seulement »)
- [ ] **P0** Projet cloud : ouvert sur **un autre ordinateur** avec le même compte, on retrouve dictionnaire, règles, corrections, journal et rapport
- [ ] **P1** Couper Internet, modifier, rétablir : l'envoi repart tout seul
- [ ] **P0** Changer de compte dans le même navigateur : les projets de l'autre compte **ne s'affichent plus**
- [ ] **P1** Projet local : rien ne part dans le cloud (il reste « Sur cet appareil seulement »)

## Phase 9 : collecte, côté chercheur (`/app/collect`)

**Enquête et questionnaire**
- [ ] **P0** Créer une enquête dans un projet de recherche
- [ ] **P0** Ajouter des questions de chaque type : texte, nombre, date, choix unique, choix multiples, GPS
- [ ] **P1** Questions à **fichier joint** : photo, signature, dessin, photo annotée, son, vidéo, fichier
- [ ] **P1** Contraintes (bornes, obligatoire) et **sauts** (question posée seulement si…)
- [ ] **P1** Sections repliables, aides derrière une icône
- [ ] **P1** **Importer des questions** : XLSForm, liste CSV / Excel (modèle téléchargeable), autre questionnaire, dictionnaire d'un projet, formulaire Kobo / ODK
- [ ] **P1** **Importer des réponses** dans une question à choix (liste collée, fichier, colonne d'un CSV) ; doublons retirés
- [ ] **P0** **Publier** la version 1 ; modifier puis publier la version 2 (le bouton ne propose pas une nouvelle version s'il n'y a rien de changé)

**Équipe de terrain**
- [ ] **P0** Créer un enquêteur : le code d'accès et le **QR code** s'affichent une seule fois
- [ ] **P1** Renouveler un code : l'ancien ne marche plus
- [ ] **P1** Créer **deux superviseurs**, chacun avec ses enquêteurs ; déplacer un enquêteur d'une équipe à l'autre
- [ ] **P1** **Quotas** par superviseur et par enquêteur
- [ ] **P1** **Zones** (recensement) : importer le CSV de découpage, confier des zones aux enquêteurs

## Phase 10 : collecte, téléphone de l'enquêteur (`/collect`)

**Installation et connexion**
- [ ] **P0** Ouvrir `/collect` et **installer l'application** sur l'écran d'accueil (Android et iPhone)
- [ ] **P0** Connexion en **scannant le QR code**, puis avec la saisie du code
- [ ] **P1** Thème et langue changés depuis le téléphone
- [ ] **P2** Tablette : mise en page élargie, choix sur deux colonnes, rotation de l'écran

**Remplir des fiches**
- [ ] **P0** Les questionnaires attribués s'affichent après connexion
- [ ] **P0** Remplir une fiche complète ; contraintes affichées en badges, sauts respectés
- [ ] **P1** Fichiers joints : photo (appareil ou galerie), signature au doigt, dessin, son, vidéo
- [ ] **P1** Position GPS enregistrée (autorisation demandée)
- [ ] **P1** Choix de la **zone** pour une enquête de recensement
- [ ] **P0** **Mode avion** : remplir 3 fiches, fermer puis rouvrir l'application ; les fiches sont toujours là
- [ ] **P0** Fiches **prêtes** et **envoyées** regroupées par questionnaire ; relire et corriger avant envoi
- [ ] **P0** Rétablir le réseau, appuyer sur **Envoyer** : les fiches arrivent chez le chercheur
- [ ] **P1** Renvoyer la même fiche sans changement : pas de doublon. Renvoyer une fiche corrigée : nouvelle révision
- [ ] **P1** Fichier de **sauvegarde** téléchargé depuis le téléphone, puis importé côté chercheur
- [ ] **P1** **Signalement** (refus, absence, accès, sécurité, matériel) envoyé, même hors réseau
- [ ] **P1** **Demande de correction** reçue : corriger ou confirmer la valeur, puis renvoyer
- [ ] **P2** Mauvaise connexion : un délai dépassé affiche « problème de réseau », la fiche reste en attente

## Phase 11 : collecte, téléphone du superviseur

- [ ] **P1** Écran **Mes équipes** : fiches et dernier envoi de son équipe seulement, **jamais les réponses**
- [ ] **P1** Signalements de son équipe : marquer vus ou réglés, avec une réponse
- [ ] **P1** **Missions** : voir sa mission et son enveloppe, déclarer une dépense hors réseau avec la **photo du reçu**
- [ ] **P1** **Rapport de mission** intermédiaire puis final ; brouillon gardé ; compléter après une demande du supérieur

## Phase 12 : collecte, suivi, qualité et corrections (côté chercheur)

- [ ] **P0** **Données reçues** : les fiches arrivent **en direct**, sans recharger la page
- [ ] **P1** Fiches par équipe et par enquêteur ; pseudonymes `ENQ-XXXX` et `SUP-XXXX` dans les données
- [ ] **P1** **Contrôle qualité** : cases vides, valeurs hors bornes et aberrantes, fiches trop rapides, tableau par enquêteur, export CSV
- [ ] **P1** **Demande de correction** depuis une fiche, à l'enquêteur d'origine ou à un autre ; valider, relancer, annuler
- [ ] **P1** Quota dépassé : les fiches en trop sont reçues « à vérifier »
- [ ] **P1** Fichiers joints : vignettes, visionneuse, téléchargement
- [ ] **P1** Recensement : couverture par niveau, carte des points, doublons de ménages, export CSV / Parquet d'une zone
- [ ] **P1** Onglet **Signalements** de l'enquête
- [ ] **P0** **Importer** les fiches reçues dans un projet, puis les nettoyer (phases 5 à 7)

## Phase 13 : organisation et équipe (`/app/organisation`)

- [ ] **P1** Sans organisation : carte « Vous travaillez seul », espace personnel
- [ ] **P1** Créer une organisation, avec ou sans logo
- [ ] **P0** **Inviter** B par e-mail : B reçoit une notification ou un e-mail, accepte ; refaire avec un refus (signalé à A)
- [ ] **P1** Changer le rôle de B (propriétaire, admin, chercheur, analyste, lecteur), y compris en lot
- [ ] **P1** B **quitte** l'organisation
- [ ] **P1** Demande de **vérification** de l'organisation ; badge « Organisation vérifiée » une fois acceptée ; renommer retire la vérification
- [ ] **P2** Tableaux de bord : vue d'ensemble, terrain, équipe, consommation avec projection

## Phase 14 : budget et finances (onglet Budget)

- [ ] **P1** **Pilotage** : indicateurs, alertes avec action recommandée, trésorerie par mois, courbe d'exécution
- [ ] **P1** Budget prévisionnel ; dépenses engagées ou payées ; salaires
- [ ] **P1** Dépense au-dessus du seuil : elle attend l'approbation d'un **autre** administrateur
- [ ] **P1** **Pièces justificatives** : jusqu'à 10 par dépense (PDF, JPEG, PNG, WebP), ouverture ; alerte « Sans justificatif »
- [ ] **P1** **Financement** : bailleurs, échéancier, versements reçus
- [ ] **P2** **Planification** : dates, plan de trésorerie
- [ ] **P1** **Missions terrain** : mission et enveloppe pour un superviseur, avances ; accepter ou refuser (avec motif) ses dépenses ; solde et reliquat
- [ ] **P1** Approuver un rapport de mission ou demander des compléments
- [ ] **P1** **Rapports** PDF, Word et Excel (gestion, suivi, trésorerie, bailleur, journal, budget prévisionnel, apports et utilisations) ; logo en tête
- [ ] **P2** Export CSV du budget

## Phase 15 : publications et partage

- [ ] **P1** **Publier** un rapport final PDF, en interne ou au grand public, en lecture seule ou en téléchargement
- [ ] **P1** Refus clair quand moins de 90 % des cellules sont remplies
- [ ] **P1** Commentaires (compte connecté), réponse de l'auteur (badge « Auteur »), suppression
- [ ] **P2** J'aime, Enregistrer (onglet « Enregistrées »), Partager (lien, WhatsApp, LinkedIn, e-mail…)
- [ ] **P1** **Retirer** une publication : elle disparaît de la liste

## Phase 16 : notifications, assistance, FAQ

- [ ] **P2** Cloche : panneau à côté du menu, liste, « Réglages » par type ; page `/app/notifications`
- [ ] **P2** Notifications reçues pour : commentaire, j'aime, invitation, demande de correction, dépense de mission
- [ ] **P2** `/app/assistance` : ouvrir un ticket (problème, fonctionnalité…)
- [ ] **P2** FAQ : recherche, thèmes, plusieurs questions ouvertes en même temps, lien direct vers une réponse
- [ ] **P2** Messages d'aide fermés avec « J'ai compris » : ils ne reviennent pas ; « Réafficher les messages d'aide » dans la FAQ

## Phase 17 : console d'administration (`/admin`, équipe DataClira)

- [ ] **P1** Accès refusé à un compte ordinaire ; double authentification demandée
- [ ] **P1** Santé de la plateforme, erreurs, croissance (chiffres globaux seulement, aucune donnée de recherche)
- [ ] **P1** Examiner une demande de vérification ; motif obligatoire pour un refus ou un retrait
- [ ] **P2** Tickets d'assistance : prise en charge, notes internes
- [ ] **P2** Onglet **Site public** : pied de page modifié et visible sur l'accueil

## Phase 18 : contrôles transversaux

**Langue et thème**
- [ ] **P1** Tout passer en **anglais** puis en **français** : aucun texte resté dans l'autre langue
- [ ] **P1** Thème clair, sombre et « système » ; le bouton de thème marche dans les trois cas
- [ ] **P2** Correcteur orthographique dans la langue de l'interface sur les zones de texte

**Écrans et confort**
- [ ] **P1** Téléphone (360 px de large) : menu en tiroir, rien ne dépasse, boutons faciles à toucher
- [ ] **P2** Menu latéral : groupes repliables, menu principal réduit à une rangée d'icônes, état gardé
- [ ] **P2** Barres de défilement visibles en clair et en sombre

**Accessibilité**
- [ ] **P1** Tout le parcours principal faisable **au clavier seul** (Tab, Entrée, Échap ferme les fenêtres)
- [ ] **P2** Lecteur d'écran (NVDA, VoiceOver ou TalkBack) : boutons et champs annoncés par leur nom
- [ ] **P2** Réglage « réduire les animations » du système respecté

## Phase 19 : sécurité et cloisonnement

- [ ] **P0** Le compte **C** ne voit **aucun** projet, enquête, fiche, budget ni membre de l'organisation de A (même en collant l'adresse d'une page de A)
- [ ] **P0** B en **lecteur** ne peut rien modifier ; en **analyste**, il ne touche pas au budget
- [ ] **P0** Un code d'enquêteur ne donne accès qu'aux enquêtes attribuées à cet enquêteur
- [ ] **P1** Après plusieurs mauvais codes sur le téléphone, la connexion est freinée sans bloquer les autres téléphones
- [ ] **P1** Un superviseur ne voit jamais les réponses des fiches
- [ ] **P1** Un lien de pièce justificative ou de fichier joint expire après quelques minutes
- [ ] **P1** Aucune donnée d'un compte ne reste visible après la déconnexion

---

## Fiche d'anomalie (à copier pour chaque problème)

```
Phase / case :
Priorité (P0, P1, P2) :
Appareil et navigateur :
Langue / thème :
Compte et rôle utilisé :
Étapes pour reproduire :
1.
2.
Résultat attendu :
Résultat obtenu :
Capture d'écran (données inventées seulement) :
```

## Bilan de la recette

| Phase | Cases cochées / total | Anomalies P0 | Anomalies P1 | Anomalies P2 | Testé par, le |
|---|---|---|---|---|---|
| 0 à 8 (studio) | | | | | |
| 9 à 12 (collecte) | | | | | |
| 13 à 17 (organisation, budget, publications) | | | | | |
| 18 et 19 (transversal, sécurité) | | | | | |

**Mise en production possible** quand il ne reste **aucune anomalie P0** et que les P1 restantes sont acceptées.
