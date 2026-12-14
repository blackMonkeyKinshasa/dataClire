-- Après les migrations de GoTrue : droits que Supabase donne sur le schéma auth.
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant select on auth.users to postgres;
