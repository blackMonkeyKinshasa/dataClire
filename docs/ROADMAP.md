# DataClira — roadmap et tickets

Chaque phase se termine par une démonstration et une revue avant d'ouvrir la suivante.
Durées indicatives pour une équipe de 2 développeurs.
Identifiants de tickets : `DC-<phase>.<n>`.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  axisFormat %b
  section Fondations
  P0 Fondations           :p0, 2026-12-07, 14d
  section Cloud
  P1 Multi-tenant         :p1, after p0, 18d
  P2 Moteur Python        :p2, after p1, 28d
  P3 Versioning           :p3, after p2, 21d
  P4 Connecteurs          :p4, after p3, 14d
  section Intelligence
  P5 Assistant IA         :p5, after p3, 28d
  P6 Stats & exports      :p6, after p4, 21d
  section Production
  P7 Durcissement         :p7, after p1, 120d
```

---

## P0 — Fondations (2 semaines)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-0.1 | CI GitHub Actions pour l'existant | Lint, typecheck, `npm test`, build et `cargo test` s'exécutent sur chaque PR vers `dev` ; une PR en échec ne peut pas être fusionnée |
| DC-0.2 | Nommage unifié `dataclira` | Plus aucune occurrence `dataclera` visible (package, e-mail de démo, nom de fichier d'export, placeholders). **Exception assumée** : les identifiants de stockage local (`dataclera-workbench`, IndexedDB `dataclera-persist`, préférence de barre latérale) sont figés et centralisés dans `lib/brand.ts` — les renommer imposerait une migration de base IndexedDB à risque, sans bénéfice visible. Le domaine Vercel `dataclera.vercel.app` relève d'un renommage de projet Vercel (hors code) |
| DC-0.3 | Monorepo : `apps/web` — **reporté** (décision du 2026-12-03 ; à reprendre avant P2, dans une branche dédiée, avec bascule du Root Directory Vercel) | Code Next déplacé sans changement fonctionnel ; `npm run dev/build/test` fonctionnent depuis la racine ; déploiement Vercel inchangé (Root Directory mis à jour) |
| DC-0.4 | `packages/pipeline-spec` v1 | JSON Schema du document pipeline (codebook, règles, dérivées, corrections) + `SEMANTICS.md` ; alignement des types TS vérifié par test (génération reportée en P2) ; sorties des 13 moteurs métier valides ; aucun changement de comportement hors bugs corrigés et documentés |
| DC-0.5 | Fixtures de conformité (moteur TS) | ≥ 1 cas par `RuleKind` et `DerivedKind` (27+ cas), exécutés en CI contre `applyPipelineToTable` — **fait : 32 cas** |
| DC-0.6 | Revue des données suivies par Git | `tmp/*.xlsx` vérifiés (absence de données personnelles) ou retirés ; `graphify-out/` et `tmp/` ignorés |
| DC-0.7 | Validation des ADR 0001–0008 | Statut de chaque ADR mis à jour (Accepté / Rejeté) avec date et décideur |

## P1 — Multi-tenant (2–3 semaines) — *requiert ADR 0006 et 0007 acceptés*

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-1.1 | Supabase CLI + migration de base | `supabase db reset` reconstruit tout ; `schema.sql`/`connexions.sql` gelés en `0000_baseline.sql` |
| DC-1.2 | Tables `profiles`, `organizations`, `organization_members`, `research_projects`, `project_members` | Trigger d'inscription : profil + organisation `personal` + rôle `owner` ; tests pgTAP verts |
| DC-1.3 | `has_org_role` + politiques RLS | Matrice de [DATABASE §4](DATABASE.md#4-rls) couverte table × rôle par pgTAP ; isolation A/B prouvée |
| DC-1.4 | Storage + politiques par préfixe `org/` | Un utilisateur de A ne peut ni lister ni lire un objet de B (test) ; URL signées ≤ 15 min |
| DC-1.5 | Réactivation Auth OTP | Parcours inscription → organisation personnelle → projet vide, derrière `NEXT_PUBLIC_AUTH_ENABLED` ; mode local inchangé si désactivé |
| DC-1.6 | Invitations et rôles | Un `admin` invite par e-mail, change un rôle, retire un membre ; chaque action dans `audit_logs` |
| DC-1.7 | Client typé côté web | Types générés (`supabase gen types`) ; décision Prisma (ADR 0006 a/b) appliquée |

## P2 — Moteur Python (4 semaines)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-2.1 | Squelette `services/core` | `uv`, FastAPI, `/health`, Docker multi-rôle (`api`, `worker`), ruff/mypy/pytest en CI |
| DC-2.2 | Vérification JWT + contexte RLS | Requête avec jeton de A sur ressource de B → 404 ; jeton expiré → 401 |
| DC-2.3 | File de tâches (pgmq) + `processing_jobs` | Mise en file transactionnelle ; tâche rejouée deux fois = un seul effet ; reprise après arrêt brutal du worker |
| DC-2.4 | Job `ingest` | CSV (encodages UTF-8/Latin-1/UTF-16, séparateurs `,;\t`) et XLSX → Parquet + `_row_id` ; en-têtes normalisés comme `normalizeHeaders` ; 10 M lignes sans dépassement mémoire du worker |
| DC-2.5 | Job `profile` (DuckDB) | Statistiques identiques au moteur TS sur les fixtures ; 10 M × 50 colonnes en < 2 min (4 vCPU / 16 Go) |
| DC-2.6 | Interpréteur DSL v1 Polars | 100 % des fixtures de conformité passent ; LazyFrame + collect en flux |
| DC-2.7 | Upload direct et suivi | Upload navigateur → Storage via URL signée ; statut du job visible en temps réel (Realtime) |
| DC-2.8 | Revue de parité Rust ([ADR 0009](adr/0009-place-de-rust.md)) | Pour chaque opération dont l'implémentation Polars diverge ou coûte à maintenir (candidats : z-scores OMS, `gain_kgd`, comparaisons `String()`), décision écrite : rester en Polars ou passer en plugin Rust partagé WASM + `pyo3-polars` ; fixtures vertes sur les deux cibles |

### Noyau Rust/WASM — améliorations mémoire (indépendantes des phases)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-R.1 | Recycler le Worker pipeline après un gros calcul | Au-delà d'un seuil (ex. 1 M de valeurs traitées), le Worker est recréé après le calcul ; mémoire WASM rendue (mesure avant/après) |
| DC-R.2 | Un seul tri par colonne | Un appel WASM unique renvoie statistiques et masque d'aberrants ; résultats identiques (fixtures 010–012 vertes) |
| DC-R.3 | Colonne lue depuis la table colonnaire | Plus de passage par les objets ligne pour construire la colonne numérique envoyée au noyau |

## P3 — Versioning et qualité (3 semaines)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-3.1 | `dataset_versions` + `transformations` | Chaque opération appliquée crée un événement complet (opération, lignes touchées, auteur, statut) |
| DC-3.2 | Dry-run et diff | Avant approbation : lignes touchées, aperçu avant/après paginé, diff par colonne |
| DC-3.3 | Approbation | Opérations destructives approuvées une par une ; `approved_by` obligatoire ; refus journalisé |
| DC-3.4 | Retour arrière | Revenir à une version antérieure sans suppression ; nouvelle branche de travail possible |
| DC-3.5 | Comparaison de versions | Schéma, lignes ajoutées/supprimées, cellules modifiées par `_row_id`, dérive des distributions |
| DC-3.6 | `validation_reports` | Rapport qualité par version et révision des règles ; export Markdown/HTML |
| DC-3.7 | Publication d'un projet local | Un projet local est envoyé, rejoué côté serveur, résultats identiques (empreintes de colonnes) |

## P4 — Connecteurs Kobo / ODK (2 semaines)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-4.1 | Connexion et test | Identifiants chiffrés (AES-GCM, `key_id`) ; test limité en débit ; jamais de secret dans les journaux |
| DC-4.2 | Synchro incrémentale | Curseurs `cursor_pk`/`cursor_at` ; resynchro idempotente (aucun doublon) ; `sync_runs` renseigné |
| DC-4.3 | Champs sensibles | Champs marqués masqués dans aperçus et IA |

## P5 — Assistant IA (4 semaines)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-5.1 | Adaptateur LLM + politique IA | `ai_policy` et sensibilité respectées (test : dataset `restricted` → aucun appel sortant) |
| DC-5.2 | Outils lecture seule | Le rôle base de l'agent n'a aucun droit d'écriture (test) ; `query_aggregate` refuse une requête sans agrégat |
| DC-5.3 | Agent unique : diagnostic + propositions | Sortie validée par le schéma DSL ; chaque proposition → `transformations(proposed)` avec justification |
| DC-5.4 | Interface de revue | Approuver / rejeter par proposition, impact chiffré affiché |
| DC-5.5 | Jeu d'évaluation | Rappel des anomalies et taux de schémas invalides mesurés et publiés dans la PR |
| DC-5.6 | Graphe LangGraph | 5 agents + orchestrateur ; `interrupt` de validation humaine ; reprise de session après approbation |

## P6 — Statistiques et exports (3 semaines)

| Ticket | Description | Critères d'acceptation |
| --- | --- | --- |
| DC-6.1 | Descriptives, corrélations, distributions | Résultats identiques à R sur jeux de référence (tolérance documentée) |
| DC-6.2 | Tests et régressions (SciPy, statsmodels) | Hypothèses et paramètres enregistrés avec le résultat ; rejouables |
| DC-6.3 | Exports SPSS / Stata / Parquet | `.sav`/`.dta` avec libellés de variables et de valeurs issus du codebook ; ouverture vérifiée |
| DC-6.4 | Rapports d'analyse | Rapport reproductible : version, opérations, paramètres, versions des bibliothèques |

## P7 — Production (continu, démarre avec P1)

Sentry + OpenTelemetry ; staging ; PITR et test de restauration ; quotas et
`usage_events` ; facturation (montants en USD) ; alertes ; revue de sécurité externe
avant ouverture aux institutions médicales.

---

## Décisions ouvertes

| # | Décision | Recommandation | Qui |
| --- | --- | --- | --- |
| 1 | ADR 0001 — monolithe Python modulaire | Accepter | Équipe |
| 2 | ADR 0002 — RLS source unique | Accepter | Équipe |
| 3 | ADR 0003 — local-first conservé | Accepter | Produit |
| 4 | ADR 0005 — pgmq avant Redis | Accepter | Équipe |
| 5 | ADR 0006 — migrations Supabase ; Prisma (a) régénéré ou (b) retiré | (b) | **CTO** |
| 6 | ADR 0007 — refonte du schéma ; base vierge ou reprise | Base vierge si aucune donnée cloud | **CTO** |
| 7 | Tables en anglais (renommage `connexions`, `soumissions`…) | Oui, dans la migration de refonte | **CTO** |
| 8 | Fournisseur LLM, région, politique `restricted` | À instruire (contrats, résidence des données) | Produit + CTO |
| 9 | Hébergeur des conteneurs `services/core` | À comparer en P2 (région, coût, mémoire) | CTO |
