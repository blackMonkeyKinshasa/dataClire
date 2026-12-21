# 0028 — Projets par compte et reprise sur un autre ordinateur

- **Statut** : Proposé
- **Date** : 2026-12-21
- **Décideurs** : équipe DataClira

## Contexte

- Les projets du studio vivent dans le navigateur (IndexedDB, ADR 0012). Une seule clé de
  sauvegarde servait à tous les comptes : en changeant de compte sur le même navigateur,
  on voyait les projets du compte précédent.
- Un projet « cloud » n'envoyait que son fichier RAW, une seule fois. Sur un autre
  ordinateur, on retrouvait les données brutes, mais pas le travail : dictionnaire,
  règles, corrections, variables dérivées, journal, rapport.
- Rien n'indiquait si les modifications étaient bien enregistrées, ni où.

## Décision

- **Un espace local par compte** (`lib/store/workspace.ts`) :
  - clé de sauvegarde `dataclera-workbench:u:{id du compte}` ; la page déconnectée a son
    propre espace « invité » ; en mode local sans compte, la clé historique reste la seule ;
  - au changement de compte, l'application enregistre l'espace courant, puis charge celui du
    nouveau compte (écran de chargement entre les deux : jamais les projets d'un autre) ;
  - l'ancien espace commun revient au compte qui y était connecté (ou au premier compte
    qui se connecte s'il n'avait pas de propriétaire cloud) ; les autres comptes ne le
    voient pas ;
  - les projets créés sans être connecté (essai) suivent le compte qui se connecte ensuite ;
  - « Supprimer mon compte » n'efface que les données brutes de ce compte.
- **Travail enregistré dans le cloud** (table `project_workspaces`, migration
  `20270101090000`) :
  - une ligne par projet cloud : l'état de travail en JSON (aucune ligne de données),
    le chemin et l'empreinte du CSV RAW courant, le nombre de lignes ;
  - enregistrement automatique trois secondes après la dernière modification ; le CSV RAW
    n'est renvoyé que s'il a changé (nouveau fichier, jamais d'écrasement) ;
  - `revision` posée par la base : un appareil ne remplace que la révision qu'il a lue.
    Si un autre appareil a enregistré entre-temps, on choisit : « Récupérer la version du
    cloud » ou « Garder ma version » ;
  - droits : lecture par qui lit le projet ; écriture par chercheur et plus ; suppression
    par admin. Un analyste voit « Lecture seule dans le cloud » et garde ses
    modifications sur son appareil.
- **Ouvrir sur un autre ordinateur** : se connecter avec le même compte, puis, dans la
  liste des projets, « Dans le cloud, pas encore sur cet appareil » → « Ouvrir sur cet
  appareil ». Le projet revient avec son travail.
- **État affiché** (liste des projets et en-tête du projet) : « Sur cet appareil
  seulement », « Enregistré dans le cloud · date », « Modifications en attente d'envoi »,
  « Envoi en cours… », « Hors ligne : envoi au retour du réseau », « Version plus récente
  dans le cloud », « Modifié aussi sur un autre appareil », « Échec de l'envoi ».
  Chaque état a son icône et son mot, en plus de la couleur.

## Conséquences

- Plusieurs personnes peuvent partager un ordinateur sans voir les projets des autres.
- Un projet cloud se reprend sur n'importe quel ordinateur, travail compris.
- Les projets restés « sur cet appareil » ne sont toujours que dans ce navigateur : pour les
  retrouver ailleurs, il faut les envoyer dans le cloud (bouton « Cloud » de la liste).
- Pas de fusion automatique : en cas de modifications sur deux appareils, l'une des deux
  versions remplace l'autre, au choix de l'utilisateur.
- Tant que la migration n'est pas appliquée, l'application retombe sur l'ancien
  comportement (RAW seul) et l'indique : « Données brutes dans le cloud ».

## Tests

- `lib/store/workspace.test.ts`, `lib/cloud/workspace-state.test.ts` ;
- pgTAP `supabase/tests/database/26_project_workspaces.test.sql` (19 tests) ;
- e2e `e2e/workspaces-local-stack.spec.ts` (deux comptes sur un navigateur, second
  appareil, version plus récente récupérée), `e2e/trial-local-stack.spec.ts`,
  `e2e/cloud-local-stack.spec.ts`.
