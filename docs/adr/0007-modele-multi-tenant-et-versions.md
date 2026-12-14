# 0007 — Organisations, versions de datasets, données hors PostgreSQL

- **Statut** : Accepté
- **Date** : 2026-12-03
- **Décideurs** : CTO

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

## Points tranchés (CTO, 2026-12-03)

- Base de production **vierge** : pas de script de reprise.
- Tables en **anglais**, y compris les tables de connexion Kobo/ODK renommées
  (`source_connections`, `source_forms`, `sync_runs`).
- Mise en œuvre progressive : P1 crée le socle multi-tenant (organisations, membres,
  projets, invitations, audit, stockage) ; datasets et versions arrivent en P2/P3,
  connexions en P4.

## Conséquences

- `datasets.raw_payload` / `clean_payload` sont supprimés (migration destructive →
  approbation explicite).
- Coût de stockage maîtrisé par une politique de rétention des versions WORKING
  intermédiaires (les RAW et VALIDATED ne sont jamais purgées automatiquement).
