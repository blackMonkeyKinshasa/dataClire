-- Volumes des offres, tels que présentés sur la page Tarifs (`lib/saas/offers.ts`).
-- Repères pour le suivi de consommation et les alertes : aucun envoi n'est bloqué.
-- Offre Équipe inchangée (50 membres, 200 Go, 1 000 000 de fiches par mois).
update public.plan_limits
  set max_members = 1, max_projects = 1, storage_bytes = 104857600, submissions_month = 100
  where plan = 'free';
update public.plan_limits
  set max_members = 5, max_projects = 10, storage_bytes = 2147483648, submissions_month = 10000
  where plan = 'pro';
