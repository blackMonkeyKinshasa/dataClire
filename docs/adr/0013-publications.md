# 0013 — Publications de travaux de recherche

- **Statut** : Proposé — *Validation CTO requise* (schéma de base)
- **Date** : 2026-12-15
- **Décideurs** : CTO
- **Remplace / Remplacé par** : — (s'appuie sur 0007, 0011, 0012)

## Contexte

Demande produit : une section « Publications » où les membres publient leurs travaux.
Tout le monde peut les consulter en lecture seule ; une fois la page fermée, rien ne doit
rester sur l'ordinateur du lecteur, sauf si l'éditeur choisit « lire et télécharger ».
Seul un travail avec au moins 90 % de données remplies après nettoyage peut être publié
au grand public ; les membres d'une équipe voient aussi les publications internes.

## Décision

- Une publication est un **instantané** de la base nettoyée d'un projet (colonnes gardées
  dans l'export, lignes traitées) et de son dictionnaire, déposé en CSV dans le bucket privé
  `publications` (`org/{org}/publications/{id}/data.csv`, 20 Mo au plus).
- Table `publications` : visibilité `internal` (membres de l'organisation, rôle viewer et
  plus) ou `public` (tout le monde, sans compte) ; accès `read` ou `read_download` ;
  statut `draft` → `published` → `withdrawn` (définitif). Contenu figé une fois publié.
- **Complétude** = part des cellules remplies (une cellule vide, faite d'espaces ou égale à un
  code manquant du dictionnaire ne compte pas), arrondie au centième **par défaut** (89,999 %
  reste sous le seuil). Même code dans le navigateur (aperçu) et sur le serveur
  (`lib/publications/completeness.ts`).
- **Le serveur décide** : le client crée un brouillon et dépose le fichier (RLS : researcher
  et plus, auteur, chemin exact) ; `POST /api/publications/{id}/publish` relit le fichier,
  recalcule la complétude, refuse le public sous 90 % (422) et écrit le statut avec la clé de
  service. La base vérifie aussi la règle (`check completeness >= 90` pour le public), et ni
  le statut ni la complétude ne sont modifiables par un client (droits par colonne).
  Un refus supprime le brouillon et son fichier.
- **Lecture** : le droit de voir est vérifié avec la session du lecteur (RLS) ; ensuite
  seulement le serveur lit le fichier. `GET /api/publications/{id}/rows` renvoie des pages de
  200 lignes au plus avec `Cache-Control: no-store, private`. Le lecteur garde ces lignes dans
  l'état React de la page : ni IndexedDB, ni localStorage, ni cache HTTP, ni service worker
  (celui de la collecte est limité à `/collect` et n'intercepte pas `/api`).
  `GET /api/publications/{id}/download` n'existe que pour `read_download` (403 sinon).
- Aucun client ne lit le fichier publié directement dans le stockage ; l'auteur voit
  seulement le fichier de son brouillon (l'API de stockage relit la ligne insérée).
- Retrait : l'auteur ou un admin de l'organisation (`withdraw_publication`, journalisé).

## Alternatives écartées

- **Bucket public ou URL signée pour la lecture** : le fichier entier arriverait chez le
  lecteur, ce qui contredit « lecture seule ».
- **`Clear-Site-Data` à la fermeture** : effacerait aussi les projets locaux de l'utilisateur
  (même origine).
- **Complétude envoyée par le navigateur** : falsifiable ; elle est donc recalculée.
- **Publication modifiable** : une publication citée doit rester identique ; on retire et on
  republie.

## Conséquences

- « Lecture seule » empêche la remise du fichier et le stockage local, pas une capture
  d'écran ni un copier-coller de ce qui est affiché : à dire clairement aux éditeurs.
- Le serveur lit le fichier entier à chaque publication et le garde en mémoire (8 fichiers
  par instance) pour la pagination : surveiller la mémoire si les publications grossissent.
- Il faut appliquer `20261216090000_publications.sql` en production avant d'ouvrir la
  fonctionnalité ; sans Supabase configuré, la page affiche « indisponible ».
