# Recette simulée : résultats du 28/12/2026

Simulation de `docs/RECETTE.md` par l'agent, dans le conteneur cloud :
- **mode local** : build de production, sans compte ;
- **mode cloud** : Supabase local sans Docker (`scripts/supabase-native/`, toutes les migrations rejouées), avec e-mails de connexion lus dans Mailpit.

Chaque case de la checklist a été rattachée à un test automatique quand il existe. Les cases qui demandent un vrai téléphone, un vrai compte Google ou un œil humain restent **à faire à la main**.

## Résultat global

| Série | Résultat |
|---|---|
| Tests unitaires (`npm test`) | **434 / 434** réussis |
| Types (`tsc --noEmit`, après `next typegen`) et lint | propres |
| Base de données (pgTAP, 32 fichiers) | **1 083 / 1 083** réussis |
| Playwright, mode local (sans compte) | **41 / 41** réussis |
| Playwright, mode cloud (Supabase local) | **51 / 51** réussis, voir la remarque 1 |
| Scripts R et Python générés, exécutés pour de vrai | 7 / 7, mêmes résultats que l'application |
| Exports du rapport (Word, PowerPoint, Excel, PDF), ouverts et lus | 4 / 4, voir l'anomalie A1 |

**Anomalie trouvée et corrigée : 1** (P2). **Anomalie P0 : aucune.**

## Anomalies

| N° | Phase | Priorité | Description | État |
|---|---|---|---|---|
| A1 | 7 (rapport) | P2 | La synthèse du rapport mélangeait les formats de nombres : « 2000 observations », « 1933 lignes (96.7 %) », mais « 3,1 % » juste après. | **Corrigée** (`lib/engine/report-doc.ts`) : « 2 000 observations », « 1 933 lignes (96,7 %) », et en anglais « 2,000 » / « 96.7 ». Vérifiée dans le PDF. |

**Remarques sur la façon de lancer les tests** (ce ne sont pas des défauts de l'application)
1. `publications-local-stack` demande `SUPABASE_SECRET_KEY` dans les variables du terminal, pas seulement dans `.env.local`. Sans elle, un test échoue et les 4 suivants ne tournent pas. Avec `set -a; . ./.env.local; set +a`, les 7 réussissent.
2. Après un `git pull`, il faut relancer `npm ci`, puis `npx next typegen` avant `tsc` (sinon `qrcode` et `ajv` sont introuvables et les routes ne sont pas typées).
3. Un serveur `next start` arrêté peut laisser un `next-server` en vie, qui sert l'ancien build (fichiers en erreur 500). Il faut libérer le port avant de relancer.

## Résultat phase par phase

Légende : ✅ vérifié par un test automatique · ⚠️ vérifié en partie · 👤 à faire à la main

| Phase | État | Ce qui a été vérifié | Reste à la main |
|---|---|---|---|
| 0 Préparation | 👤 | — | Comptes, téléphones, fichiers |
| 1 Visiteur | ⚠️ | Menu du site sur téléphone et sur ordinateur, boutons Retour, pied de page réglable, recherche et filtre des publications, téléchargement réservé aux comptes | Lecture du texte de l'accueil |
| 2 Essai sans compte | ✅ | Un seul projet en plus du démo, collecte réservée aux comptes, projet gardé après l'inscription | — |
| 3 Connexion et profil | ⚠️ | Code par e-mail, `/signup` mène à `/login`, `/bienvenue` (localisation), page Compte, second appareil, redirection après connexion sans sortir du site (test unitaire `safeNext`) | **Google** et **hCaptcha** (absents en local) |
| 4 Projet et sources | ✅ | Création et type, nom et type modifiables, import CSV, CSV d'Excel Windows-1252, fusion par clé, corrections CSV, Kobo (connexion, import, synchronisation, jeton chiffré) | Import ODK Central réel ; fichier UTF-16 |
| 5 Exploration et dictionnaire | ✅ | Chiffres clés au choix, complétude repliable (Ctrl+F simulé), lecture des graphiques, regrouper, réunir, supprimer, formule, conversion d'unités, colonnes exportées | — |
| 6 Règles et matrice | ✅ | Cas 2 000 enfants : les chiffres du guide sont retrouvés (anomalies, MAS / MAM / Normal par zone, z-scores), zscore06, actions sur les anomalies, annulation, noms longs | — |
| 7 Rapport, export, audit | ✅ | Blocs et aperçu, 14 graphiques et garde-fous. Word (7 tableaux, 4 graphiques natifs), PowerPoint (13 diapositives, 4 graphiques), Excel (10 feuilles) et PDF (6 pages) ouverts et lus. Base propre CSV, scripts R et Python exécutés, audit et annulation | Ouvrir les fichiers dans Word, PowerPoint et Excel ; lancer Stata et SPSS |
| 8 Enregistrement | ✅ | État affiché, projet cloud repris sur un autre ordinateur avec son travail, autre compte sur le même navigateur sans les projets d'Alice, projet local jamais envoyé | Coupure réseau réelle pendant une modification |
| 9 Collecte chercheur | ✅ | Enquête, questionnaire, import XLSForm / CSV / Kobo / autre questionnaire, réponses importées, publication, codes et QR code, deux superviseurs et leurs équipes, quotas, zones | — |
| 10 Téléphone enquêteur | ⚠️ | Connexion par code et par QR code (caméra simulée), fiche hors ligne puis envoyée, tablette, photo de la galerie, signature, PDF joint, renvoi sans doublon puis corrigé, signalement | **Installer l'application sur un vrai téléphone** (Android et iPhone), appareil photo réel, son et vidéo, GPS réel, mode avion réel |
| 11 Téléphone superviseur | ✅ | Mes équipes (sans les réponses), signalements vus et réglés, mission, avance et dépenses déclarées | Photo du reçu prise avec l'appareil |
| 12 Suivi et qualité | ✅ | Fiches reçues dans Supabase, grande enquête (pages, filtres, import d'une partie), recensement (couverture, doublons, export), fichiers joints vus par le chercheur | Écran en direct avec deux appareils réels |
| 13 Organisation | ✅ | Aucune organisation imposée, création avec logo, invitation acceptée (compte existant) ou refusée (sans compte, autrice prévenue), rôles en lot, analyste limitée à sa part, vérification et badge | — |
| 14 Budget | ✅ | Prévisions, salaires sous pseudonyme, dépassement, export, financement, planification, approbation, alertes, rapports bailleur (Word), gestion complète (Excel), portefeuille, missions et solde | Lire les rapports PDF du budget |
| 15 Publications | ✅ | PDF seulement, règle des 90 %, refus du serveur (faux PDF, grand public sous 90 %), commentaires et droit de réponse, retrait, j'aime, enregistrer, partager | Aperçu du lien sur WhatsApp ou LinkedIn |
| 16 Notifications, assistance, FAQ | ✅ | Cloche, filtres, réglages, demande d'assistance traitée par l'équipe, FAQ dans le parcours du dictionnaire | — |
| 17 Console `/admin` | ✅ | Refus sans rôle, double authentification TOTP, bandeau d'incident, signaux, croissance, vérification des organisations, site public | — |
| 18 Transversal | ⚠️ | Passage en anglais gardé, thème et langue dans le menu, aucune page ne déborde sur téléphone, bulles d'aide, correcteur orthographique, fenêtres au clavier (Échap, focus) | **Lecteur d'écran réel**, parcours entier au clavier, réglage « réduire les animations » |
| 19 Sécurité | ✅ | Cloisonnement entre organisations et droits par rôle (pgTAP : 1 083 tests, dont RLS), codes d'enquêteur limités à leurs enquêtes, frein par adresse IP, superviseur sans les réponses, liens signés qui expirent | Essai à la main avec le compte C sur la production |

## Ce qu'il reste à tester soi-même

1. **Téléphones réels** : installation de l'application, appareil photo, son, vidéo, GPS, mode avion (phases 10 et 11).
2. **Connexion Google** et protection hCaptcha, sur la production (phase 3).
3. **Lecteur d'écran** et parcours entier au clavier (phase 18).
4. Ouverture des exports dans Word, PowerPoint et Excel, et des scripts dans Stata et SPSS (phase 7).
5. Cloisonnement vérifié à la main sur la production avec un compte extérieur (phase 19).
