# 0031 — Mode grand volume côté serveur

- **Statut** : Proposé
- **Date** : 2026-12-21
- **Décideurs** : équipe DataClira

## Contexte

Scénario de référence : recensement des ménages de la RDC, environ 20 millions de fiches
en un mois, 80 000 à 100 000 enquêteurs, des pointes de 100 à 300 fiches par seconde le
soir. L'analyse de capacité (décembre 2026) a montré que la collecte tenait, mais que les
écrans et les tableaux de bord recomptaient ou téléchargeaient toutes les fiches :

- l'écran « Données reçues » chargeait toutes les fiches d'une enquête dans le navigateur ;
- un signal temps réel partait pour chaque fiche, et chaque écran ouvert relisait tout ;
- les tableaux de bord, les quotas et la liste des enquêtes comptaient les fiches une à une.

## Décision

1. **Synthèse tenue par la base** : table `submission_stats`, une ligne par enquête,
   personne de terrain (ou source) et jour (UTC) : reçues, à vérifier, corrigées, avec
   durée, première et dernière réception. Un déclencheur la met à jour à chaque fiche
   reçue, corrigée ou supprimée (–1 / +1). Chaque enquêteur écrit sur sa propre ligne du
   jour : pas de ligne disputée entre téléphones. Les fiches existantes sont reprises par
   la migration.
2. **Lectures réécrites sur la synthèse** : quotas (`quota_issues`), téléphone de
   l'enquêteur et du superviseur, onglet Équipes, liste des enquêtes
   (`project_submission_counts`), tableau de bord de l'organisation et de la plateforme,
   alertes, consommation du mois. Les durées médianes sont calculées sur les fiches les
   plus récentes (5 000 pour l'organisation, 2 000 par enquête, 500 par agent) : un
   échantillon borné, assez grand pour une médiane. Le tableau de bord liste les 500
   agents les plus productifs de la période et donne le total à part (`agents_total`).
3. **Écran « Données reçues » en mode grand volume** (cloud, au-delà de 5 000 fiches) :
   chiffres de la synthèse (`survey_submission_summary`), fiches par pages de 50, plus
   récentes d'abord, filtrées par la base (enquêteur, à vérifier, corrigées), avec des
   index dédiés. L'import dans un projet prend les fiches du filtre, par pages de 1 000,
   avec une barre d'avancement et un bouton Annuler ; au-delà de 200 000 fiches, il faut
   filtrer (le navigateur ne tiendrait pas). En dessous de 5 000 fiches, et en mode local,
   rien ne change.
4. **Signal temps réel regroupé** : au plus un signal « fiches » toutes les 3 secondes par
   projet (`collect_signal_gate`, sans attente entre envois). L'écran relit une fois de
   plus 3,5 s après le dernier signal, pour les fiches arrivées pendant la pause.
5. **Compression lz4** du texte d'origine et des réponses (fiches et versions archivées).

## Écarté pour l'instant

- **Découpage de `submissions` par période (partitionnement)** : la clé primaire devrait
  inclure la date, et `submission_queries` et `submission_revisions` y font référence.
  Avec la synthèse et les index par enquête, les lectures n'en ont pas besoin à 20
  millions de lignes. À revoir au-delà de 100 millions.
- **Ne garder qu'une copie de la fiche** (texte d'origine OU réponses) : le texte d'origine
  sert de preuve d'intégrité (empreinte du téléphone) ; la compression réduit déjà la
  place prise.

## Conséquences

- Une fiche coûte un peu plus à l'écriture (une ligne de synthèse mise à jour) ; en
  échange, aucune lecture ne dépend plus du nombre total de fiches.
- La synthèse peut être contrôlée à tout moment contre les fiches (test pgTAP « drift »).
- Migration `20270104090000_high_volume.sql`, 36 tests pgTAP
  (`29_high_volume.test.sql`), test de bout en bout `e2e/high-volume-local-stack.spec.ts`
  (6 000 fiches).
