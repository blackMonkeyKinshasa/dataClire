# 0007 — Organisations, versions de datasets, données hors PostgreSQL

- **Statut** : Proposé — *Validation CTO requise (refonte du schéma)*
- **Date** : 2026-12-03

## Contexte

Le schéma actuel est mono-utilisateur (`projects.user_id`), stocke les données en JSONB
(`datasets.raw_payload`, `clean_payload`) et n'a ni versions ni événements de
transformation. La cible demande organisations, rôles, RAW / WORKING / VALIDATED,
historique, rejeu et retour arrière, sur des dizaines de millions de lignes.

## Décision

1. **Tout est organisation.** Un chercheur indépendant possède une organisation
   `kind = 'personal'` créée à l'inscription. Un seul modèle d'autorisation.
2. **Les données ne sont jamais dans PostgreSQL.** Fichiers bruts et Parquet dans le
   stockage objet sous `org/{org_id}/projects/{project_id}/datasets/{dataset_id}/…` ;
   PostgreSQL ne garde que métadonnées, schéma, statistiques et pointeurs.
3. **Version = parent + opérations.** `dataset_versions` forme un arbre ;
   `transformations` porte les opérations ordonnées. La version RAW est immuable
   (empreinte SHA-256). Le Parquet d'une version est matérialisé à la demande et peut être
   supprimé puis recalculé.
4. **Retour arrière = déplacer `datasets.current_version_id`.** Aucune suppression.
5. **`_row_id` stable** attribué à l'ingestion (comme `_id` aujourd'hui), cible des
   corrections, imputations et diffs.

Détail du schéma : `docs/DATABASE.md`.

## Point à trancher

Base de production existante : vierge (migration de remplacement) ou à migrer
(script de reprise `users → organizations personal`, `projects`, `datasets` vers stockage) ?
Le mode actuel étant local-first sans compte, **base vierge** est probable — à confirmer.

## Conséquences

- `datasets.raw_payload` / `clean_payload` sont supprimés (migration destructive →
  approbation explicite).
- Coût de stockage maîtrisé par une politique de rétention des versions WORKING
  intermédiaires (les RAW et VALIDATED ne sont jamais purgées automatiquement).
