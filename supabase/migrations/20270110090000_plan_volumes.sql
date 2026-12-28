-- Volumes des offres, tels que présentés sur la page Tarifs (`lib/saas/offers.ts`).
-- Repères pour le suivi de consommation et les alertes : aucun envoi n'est bloqué.
-- Offre Étude (`pro`) : 20 000 fiches au total ; la base ne compte que par mois, le repère
-- mensuel reprend donc ce total. Offre Organisation (`team`) inchangée (50 membres, 200 Go, 1 000 000 de fiches par mois).
update public.plan_limits
  set max_members = 1, max_projects = 1, storage_bytes = 524288000, submissions_month = 500
  where plan = 'free';
update public.plan_limits
  set max_members = 10, max_projects = 1, storage_bytes = 10737418240, submissions_month = 20000
  where plan = 'pro';
