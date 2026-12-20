# 0022 — Signalements de terrain et information du superviseur

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0019 (équipes par enquête) et les demandes de correction (`submission_queries`)

## Contexte

- Les superviseurs sont sur le terrain avec leurs enquêteurs. Jusqu'ici, leur téléphone
  ne montrait que le nombre de fiches de leur équipe.
- Les remarques et signalements faits pendant l'enquête doivent aussi leur parvenir.
  C'est vrai des demandes de correction du chercheur sur une fiche de leur équipe, et des
  situations rencontrées par l'enquêteur : refus, ménage absent, accès impossible,
  sécurité, problème de questionnaire ou de matériel.
- Aucun moyen n'existait pour que l'enquêteur prévienne quelqu'un depuis l'application.

## Décision

- **Signalement depuis le téléphone** (mode cloud), stocké dans la table `field_reports` :
  - l'enquêteur choisit l'enquête, la situation (sept types) et écrit ce qui se passe ;
  - hors réseau, le signalement reste sur le téléphone (`localStorage`, par personne) et
    part au retour du réseau ; `client_id` empêche les doublons après une coupure ;
  - il va au superviseur de l'équipe de l'enquêteur dans cette enquête (copié à l'envoi),
    et aux chercheurs (notification `collect.field_report`, rôle researcher et plus) ;
  - un superviseur peut aussi signaler : son signalement va aux chercheurs ;
  - limite : 50 signalements par jour et par personne.
- **Téléphone du superviseur** : carte « Signalements et corrections de l'équipe »
  (`field_team_activity`). Elle montre :
  - les signalements de ses enquêteurs ;
  - les demandes de correction faites sur les fiches de son équipe : message, libellés des
    questions, état, note de l'enquêteur. **Jamais les valeurs**, comme l'ADR 0019 ;
  - les signalements réglés et les demandes closes restent visibles 14 jours.

  Il marque un signalement « Vu » ou « Réglé », avec une réponse que l'enquêteur lit
  dans « Mes signalements ».
- **Chercheur** : onglet « Signalements » de l'enquête. Filtres « À suivre » et « Tous » ;
  il peut marquer vu, régler ou rouvrir un signalement, avec une note.
- **Droits** :
  - lecture pour analyst et plus ;
  - traitement par le chercheur (`handle_field_report`) : researcher et plus ;
  - écriture uniquement par les fonctions ; le téléphone ne lit aucune table.

## Alternatives écartées

- **Notifier le superviseur par e-mail ou SMS** : le superviseur n'a pas de compte, et
  l'envoi de SMS demanderait un fournisseur payant. Le téléphone qu'il a déjà suffit.
- **Montrer les valeurs des fiches au superviseur** : contraire à l'ADR 0019 ; le libellé
  de la question et le message du chercheur suffisent pour relancer l'enquêteur.
- **Signalement lié à une fiche** : un refus ou une absence ne produit justement pas de
  fiche ; le lien est donc facultatif, et non retenu pour l'instant.

## Conséquences

- Migration `20261228090000_field_reports.sql`, 28 tests pgTAP (`22_field_reports`),
  `e2e/field-reports-local-stack.spec.ts`.
- Mode serveur local (sans cloud) : inchangé, pas de signalement.
- Avec le même lot, la lisibilité des cartes a été corrigée :
  - une règle CSS globale hors couche (`* { border-color }`) écrasait toutes les
    couleurs de bordure ; elle est maintenant dans `@layer base` ;
  - les cartes sont plus claires que le fond ;
  - les champs ont une bordure à 3:1 ;
  - les questions des enquêtes ont leur propre couleur (`bg-question`, liseré cyan),
    dans l'éditeur comme sur le téléphone.
