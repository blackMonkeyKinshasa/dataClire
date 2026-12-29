-- Nom commercial « Moko » (ancien nom : DataClira) dans les textes renvoyés par les fonctions
-- (« Membre DataClira », messages d'erreur). `create or replace` garde les droits existants ;
-- aucune donnée n'est modifiée. Les identifiants techniques (réglages, tâches cron) restent.
do $$
declare
  f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prosrc like '%DataClira%'
  loop
    execute replace(pg_get_functiondef(f.oid), 'DataClira', 'Moko');
  end loop;
end;
$$;
