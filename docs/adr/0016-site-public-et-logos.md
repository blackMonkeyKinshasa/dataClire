# 0016 — Site public : pied de page réglable, logos d'organisation, vitrine

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira
- **Remplace / Remplacé par** : complète 0014 (vérification) et 0015 (tableaux de bord)

## Contexte

La page d'accueil poussait surtout à « essayer sans compte » : pas de bouton d'inscription
visible, un pied de page sans contact ni réseaux, aucune trace des publications ni des
organisations qui utilisent DataClira. Les organisations n'avaient pas de logo.

## Décision

- **Réglages du site** : table `site_settings` (une ligne) lisible sans compte, modifiée
  par un superadmin en double authentification (`platform_update_site_settings`, journalisé
  dans `platform_audit_logs`). Contenu : phrase de présentation, e-mail, téléphone,
  adresse, 8 réseaux (https:// seulement), 8 liens libres (https:// ou chemin du site,
  jamais `javascript:`), affichage des logos et des dernières publications. Onglet « Site
  public » de la console `/admin`, avec aperçu.
- **Logos** : bucket public `org-logos` (PNG, JPEG, WebP ; 512 Kio ; pas de SVG, qui peut
  porter du script), chemin `{org}/logo-{horodatage}.{ext}`, dépôt par les administrateurs
  de l'organisation, enregistrement par `set_org_logo` (fichier vérifié, journalisé).
  Facultatif à la création (« Nouvelle organisation »), **exigé pour demander la
  vérification** ; une organisation vérifiée ou en cours d'examen peut le remplacer, pas
  le retirer. L'équipe qui examine la demande voit le logo.
- **Vitrine** : `public_showcase()` renvoie les organisations d'équipe vérifiées qui ont un
  logo ; l'accueil affiche ces logos et les trois dernières publications grand public.
  Chaque section disparaît si elle est vide ou masquée par les réglages.
- **Accueil** : comptes activés, « Créer un compte gratuit » et « Se connecter » passent
  en premier ; l'essai sans compte reste proposé en lien.
- Politique de sécurité du contenu : `img-src` autorise l'origine Supabase (logos).

## Alternatives écartées

- Réglages dans un fichier versionné : chaque changement de contact demanderait un
  déploiement.
- Logos dans le bucket privé `org-assets` : il faudrait une URL signée par visiteur.
- Accepter le SVG : risque de script ; un PNG suffit pour un logo.

## Conséquences

- Un logo changé après la vérification apparaît tout de suite sur l'accueil : l'action
  est journalisée, et l'équipe peut retirer la vérification en cas d'abus.
- Migration `20261221090000_site_showcase.sql` à appliquer en production, après
  `20261220090000_dashboards.sql`.
