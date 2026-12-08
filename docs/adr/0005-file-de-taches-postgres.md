# 0005 — File de tâches dans PostgreSQL avant Redis

- **Statut** : Proposé
- **Date** : 2026-12-03

## Contexte

Les traitements lourds (ingestion, profilage, exécution, export, IA) doivent être
asynchrones, idempotents et reprenables. Le cahier des charges propose Redis + Celery ou
Dramatiq. Le volume attendu au lancement est de l'ordre de quelques centaines de tâches
par jour, chacune longue (secondes à minutes).

## Décision

- File de messages : **Supabase Queues (extension `pgmq`)**.
- État métier de la tâche : table `processing_jobs` (statut, tentatives, résultat),
  écrite dans **la même transaction** que la mise en file → pas de tâche fantôme.
- Idempotence : `processing_jobs.idempotency_key` unique ; un worker qui reprend une tâche
  déjà `succeeded` se contente d'acquitter le message.
- Délai de visibilité du message > durée maximale de la tâche ; heartbeat du worker.
- Abstraction `jobs.queue.Queue` dans le code pour pouvoir changer d'implémentation.

## Alternatives écartées

- **Redis + Celery** : un composant d'infrastructure de plus, Celery lourd à configurer,
  et état des tâches séparé de la base (double écriture).
- **Redis + Dramatiq** : bon choix **quand** le débit dépassera ce que PostgreSQL absorbe
  confortablement ; l'abstraction ci-dessus rend la bascule locale.

## Conséquences

- Critère de bascule (nouvel ADR) : > ~50 messages/s soutenus, ou besoin de pub/sub temps
  réel que Supabase Realtime ne couvre pas.
