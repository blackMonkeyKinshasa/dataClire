-- Droits du rôle service_role (clé secrète sb_secret_…) sur le schéma public.
--
-- Les projets Supabase récents ne donnent plus, par défaut, SELECT / INSERT / UPDATE /
-- DELETE aux rôles de l'API sur les tables créées par `postgres` : seuls REFERENCES,
-- TRIGGER et TRUNCATE restaient. Les droits de `authenticated` sont accordés table par
-- table dans les migrations précédentes ; ceux de service_role manquaient, d'où
-- « permission denied » pour /api/health (health_checks, plan_limits) et les workers.
--
-- service_role contourne la RLS : ces droits ne concernent que le serveur (route
-- /api/health, workers). La clé ne quitte jamais le serveur (docs/SECURITY.md).

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public
  grant usage, select on sequences to service_role;
