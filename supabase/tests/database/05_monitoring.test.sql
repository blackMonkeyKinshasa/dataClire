-- Supervision (ADR 0011) : équipe DataClira et tableau de bord du propriétaire.
-- Acteurs : Sam (superadmin DataClira), Olga (observer DataClira), Alice (owner du labo),
-- Bob (researcher du labo), Dave (owner d'un autre labo).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, last_sign_in_at) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', now()),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', now() - interval '2 days'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', null),
  ('5a000000-0000-4000-8000-000000000001', 'sam@dataclira.org', now()),
  ('0a000000-0000-4000-8000-000000000002', 'olga@dataclira.org', now());

-- Premier superadmin : ajouté en SQL (service_role), jamais par l'API.
insert into public.platform_admins (user_id, role) values ('5a000000-0000-4000-8000-000000000001', 'superadmin');

insert into public.organizations (id, kind, name, slug, plan) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo', 'free'),
  ('11000000-0000-4000-8000-000000000011', 'team', 'Autre', 'autre', 'team');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('11000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000004', 'owner');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Étude', 'a0000000-0000-4000-8000-000000000001');
insert into public.audit_logs (org_id, actor_id, action, entity) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'project.created', 'project');

-- Données techniques écrites par le serveur (service_role).
insert into storage.buckets (id, name) values ('datasets', 'datasets') on conflict do nothing;
insert into storage.objects (bucket_id, name, metadata) values
  ('datasets', 'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/datasets/d/raw/a.csv',
   '{"size": 1000000000}');
insert into public.processing_jobs (org_id, project_id, kind, status, idempotency_key, queued_at, started_at, finished_at) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'ingest', 'failed', 'job-fail-0001',
   now() - interval '1 hour', now() - interval '59 minutes', now() - interval '58 minutes'),
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'profile', 'succeeded', 'job-ok-00001',
   now() - interval '2 hours', now() - interval '2 hours', now() - interval '119 minutes');
insert into public.app_events (level, source, code, message, org_id) values
  ('error', 'worker', 'ingest.parse_failed', 'Fichier illisible', '10000000-0000-4000-8000-000000000010'),
  ('critical', 'db', 'db.connections', 'Connexions saturées', null);
insert into public.health_checks (component, status, latency_ms) values ('database', 'ok', 12), ('storage', 'degraded', 900);

-- ---------------------------------------------------------------- utilisateurs ordinaires
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select public.platform_overview() $$, '42501', null, 'owner d''un compte : pas de supervision plateforme');
select is((select count(*)::int from public.app_events), 0, 'owner : ne lit pas les événements techniques en direct');
select is((select count(*)::int from public.platform_admins), 0, 'owner : ne voit pas l''équipe DataClira');
select throws_ok($$ insert into public.platform_admins (user_id, role) values ('a0000000-0000-4000-8000-000000000001', 'superadmin') $$,
  '42501', null, 'personne ne s''auto-proclame superadmin');

-- ---------------------------------------------------------------- tableau de bord du propriétaire
select is((public.org_overview('10000000-0000-4000-8000-000000000010') -> 'usage' -> 'storage_bytes' ->> 'used')::bigint,
  1000000000::bigint, 'owner : stockage utilisé');
select is((public.org_overview('10000000-0000-4000-8000-000000000010') -> 'usage' -> 'storage_bytes' ->> 'limit')::bigint,
  1073741824::bigint, 'owner : limite de l''offre gratuite');
select is((public.org_overview('10000000-0000-4000-8000-000000000010') -> 'team' ->> 'members')::int, 2, 'owner : membres');
select results_eq(
  $$ select code from public.org_alerts('10000000-0000-4000-8000-000000000010') order by code $$,
  $$ values ('jobs.failed'), ('quota.storage') $$, 'alertes : tâche en échec, stockage à plus de 80 %');
select is((select count(*)::int from public.org_activity('10000000-0000-4000-8000-000000000010', 7)), 7,
  'activité : une ligne par jour');
select is((select actions_30d::int from public.org_member_activity('10000000-0000-4000-8000-000000000010')
           where email = 'bob@example.org'), 1, 'activité des membres');
select is((select code from public.org_recent_errors('10000000-0000-4000-8000-000000000010')), 'ingest.parse_failed',
  'erreurs de l''organisation (pas celles des autres)');
select throws_ok($$ select public.org_overview('11000000-0000-4000-8000-000000000011') $$, '42501', null,
  'owner : pas le tableau de bord d''une autre organisation');
select lives_ok($$ select public.report_client_event('error', 'ui.render', 'Erreur d''affichage', '10000000-0000-4000-8000-000000000010') $$,
  'le navigateur remonte une erreur');
select lives_ok($$ select public.report_client_event('critical', 'ui.render', 'x', '11000000-0000-4000-8000-000000000011') $$,
  'événement vers une organisation étrangère : accepté mais détaché');
reset role;

select is((select count(*)::int from public.app_events where source = 'web' and level = 'critical'), 0,
  'le navigateur ne peut pas émettre de « critical »');
select is((select count(*)::int from public.app_events where source = 'web' and org_id = '11000000-0000-4000-8000-000000000011'), 0,
  'le navigateur ne rattache pas un événement à une organisation dont il n''est pas membre');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select public.org_overview('10000000-0000-4000-8000-000000000010') $$, '42501', null,
  'researcher : pas de tableau de bord propriétaire');
select is((select count(*)::int from public.active_incidents()), 0, 'aucun incident en cours');
reset role;

-- ---------------------------------------------------------------- équipe DataClira
set local role authenticated;
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal1"}';
select throws_ok($$ select public.platform_overview() $$, '42501', null, 'superadmin sans double authentification : refusé');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}';
select is((public.platform_overview() -> 'organizations' ->> 'team')::int, 2, 'vue globale : organisations');
select is((public.platform_overview() -> 'jobs' ->> 'failed_24h')::int, 1, 'vue globale : tâches en échec');
select is((public.platform_overview() -> 'errors' ->> 'critical_24h')::int, 1, 'vue globale : erreurs critiques');
select is(public.platform_overview() -> 'health' -> 'storage' ->> 'status', 'degraded', 'vue globale : santé par composant');
select is((select storage_bytes from public.platform_org_stats('labo')), 1000000000::bigint, 'par organisation : stockage');
select is((select count(*)::int from public.platform_org_stats()), 7, 'par organisation : toutes listées (dont 5 espaces personnels)');
select is((select jobs::int from public.platform_job_stats(24) where kind = 'ingest'), 1, 'tâches par type');
select is((select count(*)::int from public.platform_timeseries(24)), 24, 'série horaire');
select ok((select count(*) from public.platform_error_summary(24)) >= 2, 'erreurs regroupées');
select is((select count(*)::int from public.processing_jobs), 0, 'superadmin : aucun accès direct aux données des organisations');
select is((select count(*)::int from public.research_projects), 0, 'superadmin : aucun projet visible');
select lives_ok($$ select public.platform_set_admin('0a000000-0000-4000-8000-000000000002', 'observer') $$, 'superadmin : ajoute Olga');
select lives_ok(
  $$ select public.platform_upsert_incident(null, 'Stockage lent', 'major', 'investigating', '{storage}', 'Imports ralentis') $$,
  'superadmin : ouvre un incident');
select throws_ok($$ select public.platform_set_admin('5a000000-0000-4000-8000-000000000001', null) $$, '22023', null,
  'un superadmin ne se retire pas lui-même');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "0a000000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2"}';
select lives_ok($$ select public.platform_overview() $$, 'observer : lit la supervision');
select throws_ok($$ select public.platform_upsert_incident(null, 'x', 'minor', 'investigating') $$, '42501', null,
  'observer : ne gère pas les incidents');
select throws_ok($$ select public.platform_set_admin('a0000000-0000-4000-8000-000000000001', 'support') $$, '42501', null,
  'observer : ne nomme personne');
select is((select count(*)::int from public.platform_audit_logs), 0, 'observer : ne lit pas le journal de l''équipe');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select public_message from public.active_incidents()), 'Imports ralentis', 'utilisateur : voit le bandeau d''incident');
select is((select count(*)::int from public.platform_incidents), 0, 'utilisateur : notes internes inaccessibles');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select ok(exists (select 1 from public.org_alerts('10000000-0000-4000-8000-000000000010') where code = 'platform.incident'),
  'tableau de bord propriétaire : incident en cours signalé');
reset role;

select results_eq($$ select action from public.platform_audit_logs order by id $$,
  $$ values ('platform.admin_changed'), ('incident.updated') $$, 'actions de l''équipe DataClira journalisées');
select throws_ok($$ delete from public.platform_audit_logs $$, '42501', null, 'journal de l''équipe : ajout seul');
select ok((public.purge_monitoring() ->> 'app_events')::int >= 0, 'purge des données techniques');

select * from finish();
rollback;
