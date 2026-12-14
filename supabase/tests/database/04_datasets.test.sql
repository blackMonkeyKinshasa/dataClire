-- Datasets, versions, transformations, tâches, connexions, IA, consommation.
-- Acteurs : Alice (owner), Bob (researcher), Eve (analyst), Carol (viewer), Dave (extérieur).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org'),
  ('e0000000-0000-4000-8000-000000000005', 'eve@example.org');

insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, restricted, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Ouvert', false,
   'a0000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000010', 'Restreint', true,
   'a0000000-0000-4000-8000-000000000001');

-- ---------------------------------------------------------------- Bob (researcher)
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok(
  $$ insert into public.datasets (id, org_id, project_id, name, created_by)
     values ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010',
             '20000000-0000-4000-8000-000000000020', 'Anthropométrie', 'b0000000-0000-4000-8000-000000000002') $$,
  'researcher : crée un dataset');
select throws_ok(
  $$ insert into public.datasets (org_id, project_id, name, created_by)
     values ('10000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000030', 'X',
             'b0000000-0000-4000-8000-000000000002') $$,
  '42501', null, 'researcher : pas de dataset dans un projet restreint sans accès');
select throws_ok(
  $$ insert into public.dataset_versions (dataset_id, stage, dsl_version, created_by)
     values ('40000000-0000-4000-8000-000000000040', 'raw', '1', 'b0000000-0000-4000-8000-000000000002') $$,
  '23514', null, 'RAW : empreinte obligatoire');
select lives_ok(
  $$ insert into public.dataset_versions (id, dataset_id, stage, content_sha256, original_filename, dsl_version, created_by)
     values ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 'raw',
             repeat('a', 64), 'mesures.csv', '1', 'b0000000-0000-4000-8000-000000000002') $$,
  'researcher : version RAW');
select lives_ok(
  $$ insert into public.dataset_versions (id, dataset_id, parent_id, stage, dsl_version, created_by)
     values ('50000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000040',
             '50000000-0000-4000-8000-000000000001', 'working', '1', 'b0000000-0000-4000-8000-000000000002') $$,
  'researcher : version WORKING dérivée');
select results_eq(
  $$ select number, org_id::text from public.dataset_versions order by number $$,
  $$ values (1, '10000000-0000-4000-8000-000000000010'), (2, '10000000-0000-4000-8000-000000000010') $$,
  'numéros attribués par la base, organisation recopiée du dataset');
select throws_ok(
  $$ update public.dataset_versions set content_sha256 = repeat('b', 64) where id = '50000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'RAW : empreinte non modifiable');
select lives_ok(
  $$ update public.dataset_versions set row_count = 120, column_count = 8 where id = '50000000-0000-4000-8000-000000000001' $$,
  'RAW : décrite une fois (profilage)');
select throws_ok(
  $$ update public.dataset_versions set row_count = 121 where id = '50000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'RAW décrite : contenu non modifiable');
select lives_ok(
  $$ update public.dataset_versions set storage_prefix = 'org/10000000-0000-4000-8000-000000000010/x'
     where id = '50000000-0000-4000-8000-000000000002' $$,
  'matérialisation : storage_prefix modifiable');
select lives_ok(
  $$ update public.datasets set current_version_id = '50000000-0000-4000-8000-000000000002'
     where id = '40000000-0000-4000-8000-000000000040' $$,
  'version courante déplacée (retour arrière possible)');

select lives_ok(
  $$ insert into public.transformations (id, dataset_id, base_version_id, seq, operation, dsl_version, idempotency_key, performed_by)
     values ('60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040',
             '50000000-0000-4000-8000-000000000001', 1, '{"op": "drop_rows", "where": "age > 59"}', '1', 'op-0001-xyz',
             'b0000000-0000-4000-8000-000000000002') $$,
  'researcher : propose une opération');
select throws_ok(
  $$ insert into public.transformations (dataset_id, base_version_id, seq, operation, dsl_version, idempotency_key, performed_by, actor_kind)
     values ('40000000-0000-4000-8000-000000000040', '50000000-0000-4000-8000-000000000001', 2, '{"op": "x"}', '1',
             'op-0002-xyz', 'b0000000-0000-4000-8000-000000000002', 'agent') $$,
  '42501', null, 'un client ne se fait pas passer pour l''IA');
select throws_ok(
  $$ update public.transformations set operation = '{"op": "autre"}' where id = '60000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'opération non modifiable après coup');
select lives_ok($$ select public.review_transformation('60000000-0000-4000-8000-000000000001', true, 'ok') $$,
  'researcher : approuve');
select is((select status::text from public.transformations), 'approved', 'statut : approuvée');

select lives_ok($$ select public.freeze_version('50000000-0000-4000-8000-000000000002') $$, 'researcher : fige la version');
select is((select stage::text from public.dataset_versions where id = '50000000-0000-4000-8000-000000000002'), 'validated',
  'version figée = validated');
select throws_ok(
  $$ update public.dataset_versions set row_count = 1 where id = '50000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'version figée : contenu non modifiable');
select throws_ok($$ select public.freeze_version('50000000-0000-4000-8000-000000000001') $$, '22023', null,
  'une RAW ne se fige pas');

select lives_ok(
  $$ insert into public.cleaning_rules (org_id, project_id, name, operation, dsl_version, created_by)
     values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Âge', '{"op": "a"}', '1',
             'b0000000-0000-4000-8000-000000000002') $$,
  'researcher : crée une règle');
update public.cleaning_rules set operation = '{"op": "b"}';
update public.cleaning_rules set active = false;
select is((select revision from public.cleaning_rules), 2, 'révision incrémentée seulement si l''opération change');

select isnt(public.enqueue_job('20000000-0000-4000-8000-000000000020', 'ingest', '{}', 'job-0001-abc'), null,
  'researcher : met une ingestion en file');
select is(public.enqueue_job('20000000-0000-4000-8000-000000000020', 'ingest', '{}', 'job-0001-abc'),
  (select id from public.processing_jobs), 'même clé : même tâche (idempotent)');
select throws_ok($$ update public.processing_jobs set status = 'succeeded' $$, '42501', null,
  'statut d''une tâche : workers seulement');
select throws_ok($$ select public.start_ai_session('20000000-0000-4000-8000-000000000020', 'm', 'p1') $$, '42501', null,
  'IA désactivée par défaut (politique off)');
reset role;

-- ---------------------------------------------------------------- Eve (analyst), Carol (viewer), Dave
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.enqueue_job('20000000-0000-4000-8000-000000000020', 'ingest', '{}', 'job-0002-abc') $$,
  '42501', null, 'analyst : pas d''ingestion');
select isnt(public.enqueue_job('20000000-0000-4000-8000-000000000020', 'export', '{}', 'job-0003-abc'), null,
  'analyst : lance un export');
select lives_ok(
  $$ insert into public.exports (dataset_id, version_id, format, requested_by)
     values ('40000000-0000-4000-8000-000000000040', '50000000-0000-4000-8000-000000000002', 'csv',
             'e0000000-0000-4000-8000-000000000005') $$,
  'analyst : enregistre un export');
select throws_ok($$ select public.freeze_version('50000000-0000-4000-8000-000000000001') $$, 'P0002', null,
  'analyst : ne fige pas');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.dataset_versions), 2, 'viewer : lit les versions');
select is((select count(*)::int from public.exports), 0, 'viewer : ne voit pas les exports');
select throws_ok($$ select public.enqueue_job('20000000-0000-4000-8000-000000000020', 'profile', '{}', 'job-0004-abc') $$,
  '42501', null, 'viewer : ne lance rien');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.datasets), 0, 'extérieur : aucun dataset');
select is((select count(*)::int from public.dataset_versions), 0, 'extérieur : aucune version');
select is((select count(*)::int from public.transformations), 0, 'extérieur : aucune transformation');
reset role;

-- ---------------------------------------------------------------- Alice (owner) : IA, connexions, consommation
update public.organizations set ai_policy = 'masked' where id = '10000000-0000-4000-8000-000000000010';
insert into public.usage_events (org_id, kind, quantity) values ('10000000-0000-4000-8000-000000000010', 'rows', 1200);

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select isnt(public.start_ai_session('20000000-0000-4000-8000-000000000020', 'claude', 'p1',
  '40000000-0000-4000-8000-000000000040'), null, 'IA permise par la politique « masked »');
update public.datasets set sensitivity = 'restricted';
select throws_ok(
  $$ select public.start_ai_session('20000000-0000-4000-8000-000000000020', 'claude', 'p1', '40000000-0000-4000-8000-000000000040') $$,
  '42501', null, 'dataset restricted : jamais envoyé à l''IA');
select lives_ok(
  $$ insert into public.source_connections (org_id, platform, label, server_url, credentials_encrypted, created_by)
     values ('10000000-0000-4000-8000-000000000010', 'kobo', 'Kobo', 'https://kf.kobotoolbox.org', '\x00ff',
             'a0000000-0000-4000-8000-000000000001') $$,
  'admin : enregistre une connexion Kobo');
select throws_ok($$ select credentials_encrypted from public.source_connections $$, '42501', null,
  'identifiants chiffrés jamais relus par le client');
select throws_ok(
  $$ insert into public.source_connections (org_id, platform, label, server_url)
     values ('10000000-0000-4000-8000-000000000010', 'odk', 'ODK', 'http://odk.local') $$,
  '23514', null, 'connexion en https seulement');
select is((select quantity from public.current_month_usage('10000000-0000-4000-8000-000000000010') where kind = 'rows'),
  1200::numeric, 'consommation du mois');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.source_connections), 1, 'researcher : voit la connexion');
select is((select count(*)::int from public.usage_events), 0, 'researcher : pas la consommation');
select is((select count(*)::int from public.ai_sessions), 0, 'researcher : pas la session IA d''une autre personne');
reset role;

select * from finish();
rollback;
