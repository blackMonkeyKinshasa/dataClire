# 0018 — Notifications centrales, « j'aime », enregistrements et partage des publications

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0013 (publications) et 0017 (assistance)

## Contexte

- Rien ne prévenait une personne qu'on avait commenté son rapport, changé son rôle, ou
  répondu à sa demande d'assistance : il fallait revenir voir chaque écran.
- Les publications n'avaient ni « j'aime », ni moyen de les garder pour plus tard, ni
  partage simple (lien, réseaux) ; un lien collé dans WhatsApp n'affichait aucun aperçu.

## Décision

- **Notifications** : table `notifications`, une ligne par destinataire, écrite
  **seulement par la base** (triggers et fonction interne `notify`, non exécutable par
  l'API). Événements :
  - publications : commentaire (auteur), réponse (auteur du commentaire), « j'aime »
    (auteur), nouvelle publication (toute l'organisation), retrait par un admin (auteur) ;
  - organisation : arrivée d'un membre invité (admins), changement de rôle et départ
    (la personne), décision de vérification (admins) ;
  - assistance : réponse de l'équipe DataClira (jamais les notes internes), changement
    d'état ;
  - collecte : un enquêteur a répondu à une demande de correction (son auteur).
- Le texte n'est pas stocké : `kind` + `data` (titre, organisation, rôle, nombre…) sont
  mis en mots par l'interface, en français ou en anglais. Un événement répété sur le
  même sujet met à jour la notification non lue (« Léa et 2 autre(s) aiment… ») au lieu
  d'en empiler. Jamais de notification pour sa propre action.
- Lecture, « marquer lu », suppression : la personne seule (RLS). Réglages « Me prévenir
  quand… » par type (`notification_preferences`, liste fermée). Ménage quotidien :
  lues depuis 90 jours, toutes au-delà d'un an (`purge_notifications`, pg_cron).
- Interface : cloche avec pastille dans le menu (relue toutes les 60 s quand l'onglet est
  visible, au retour sur l'onglet et à chaque page), page `/app/notifications` (filtres,
  Aujourd'hui / Cette semaine / Plus ancien, réglages). Pas d'e-mail pour l'instant.
- **J'aime et enregistrements** : `publication_likes`, `publication_saves`, une ligne par
  personne et publication lisible, écrites par `toggle_publication_like` /
  `toggle_publication_save` (vrais comptes seulement, pas les sessions anonymes de
  collecte ; 300 « j'aime » par heure au plus). Personne ne voit la liste de qui a aimé :
  les compteurs passent par `publication_social`, lisible sans compte pour les
  publications grand public. Onglet « Enregistrées » dans `/publications`.
- **Partage** : lien copié, partage natif du téléphone, WhatsApp, LinkedIn, X,
  Facebook, Telegram, e-mail. Une publication interne ne propose que le lien et l'e-mail,
  avec l'avertissement que le lien ne s'ouvre que pour les membres. Les publications
  grand public ont un aperçu (Open Graph : titre, éditeur, résumé), lu avec la clé
  publique ; les pages restent non indexées.

## Alternatives écartées

- Texte de la notification écrit par la base : figé dans une langue.
- Temps réel (Realtime) : une connexion permanente par onglet pour un signal qui peut
  attendre une minute ; à reconsidérer si le besoin apparaît.
- Compteur de « j'aime » dans `publications` : chaque clic modifierait une ligne figée
  après publication.

## Conséquences

- Migration `20261223090000_notifications_social.sql` (46 tests pgTAP), après
  `20261222090000_team_support_budget.sql` dont elle utilise les tickets.
- À appliquer en production avant de déployer ce code : la cloche et les boutons
  appellent ces fonctions (sans elles, la cloche reste cachée et les compteurs à zéro).
