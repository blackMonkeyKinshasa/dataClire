-- Équipes de terrain par enquête (migration 20261225090000).
-- Acteurs : Bob (researcher), Erin (analyst) ; Sam et Tia (superviseurs), Ali, Ben,
-- Cléo (enquêteurs) ; deux sessions anonymes de téléphone (Sam, Tia).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-teams');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002'),
  ('21000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Autre projet', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002'),
  ('41000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Écoles', 'open', 'b0000000-0000-4000-8000-000000000002');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select set_config('t.sam_code', access_code, true), set_config('t.sam', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Sam', 'supervisor');
select set_config('t.tia_code', access_code, true), set_config('t.tia', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Tia', 'supervisor');
select set_config('t.other', agent_id::text, true)
  from public.create_field_agent('21000000-0000-4000-8000-000000000021', 'Ugo', 'supervisor');
select set_config('t.ali', agent_id::text, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben', agent_id::text, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
select set_config('t.cleo', agent_id::text, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Cléo');
-- Depuis l'ADR 0020, un superviseur d'un autre projet de l'organisation est accepté : Ugo est retiré.
select public.revoke_field_agent(current_setting('t.other')::uuid);
\o

-- ---------------------------------------------------------------- deux superviseurs, une enquête
select lives_ok($$ insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.tia')::uuid) $$,
  'deux superviseurs sur la même enquête');
select throws_ok($$ insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid) $$,
  '22023', null, 'un enquêteur n''est pas superviseur');
select throws_ok($$ insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.other')::uuid) $$,
  '22023', null, 'superviseur retiré : refusé');

-- Équipes : Sam encadre Ali et Ben, Tia encadre Cléo.
select lives_ok($$ insert into public.survey_assignments (org_id, survey_id, agent_id, supervisor_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid, current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid, current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, current_setting('t.tia')::uuid) $$,
  'chaque enquêteur rejoint l''équipe d''un superviseur');
select throws_ok($$ insert into public.survey_assignments (org_id, survey_id, agent_id, supervisor_id) values
  ('10000000-0000-4000-8000-000000000010', '41000000-0000-4000-8000-000000000041', current_setting('t.ali')::uuid, current_setting('t.sam')::uuid) $$,
  '23503', null, 'équipe d''un superviseur qui n''est pas sur cette enquête : refusée');
select lives_ok($$ insert into public.survey_assignments (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '41000000-0000-4000-8000-000000000041', current_setting('t.ali')::uuid) $$,
  'autre enquête : Ali sans superviseur');
select is((select count(*)::int from public.survey_assignments where survey_id = '40000000-0000-4000-8000-000000000040' and supervisor_id = current_setting('t.sam')::uuid),
  2, 'équipe de Sam : deux enquêteurs');

-- Changer d'équipe : une seule équipe par enquêteur et par enquête.
select lives_ok($$ update public.survey_assignments set supervisor_id = current_setting('t.tia')::uuid
  where survey_id = '40000000-0000-4000-8000-000000000040' and agent_id = current_setting('t.ben')::uuid $$,
  'Ben passe dans l''équipe de Tia');
select is((select supervisor_id from public.survey_assignments
  where survey_id = '40000000-0000-4000-8000-000000000040' and agent_id = current_setting('t.ben')::uuid), current_setting('t.tia')::uuid,
  'Ben : équipe de Tia');
select throws_ok($$ update public.survey_assignments set assigned_at = now() where agent_id = current_setting('t.ben')::uuid $$,
  '42501', null, 'seule l''équipe se modifie, pas le reste de l''attribution');

-- ---------------------------------------------------------------- lecture et progression
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.survey_supervisors), 0, 'analyste : ne voit pas les équipes');
select throws_ok($$ select * from public.survey_team_progress('40000000-0000-4000-8000-000000000040') $$, 'P0002', null,
  'analyste : pas de suivi d''équipe');
select throws_ok($$ insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '41000000-0000-4000-8000-000000000041', current_setting('t.sam')::uuid) $$,
  '22023', null, 'analyste : ne compose pas les équipes (ne voit pas les superviseurs)');
reset role;

insert into public.submissions (id, org_id, project_id, survey_id, version, agent_id, source, answers, payload, checksum, status) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '40000000-0000-4000-8000-000000000040', 1, current_setting('t.ali')::uuid, 'agent', '{}', '{}', repeat('a', 64), 'received'),
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '40000000-0000-4000-8000-000000000040', 1, current_setting('t.ali')::uuid, 'agent', '{}', '{}', repeat('b', 64), 'review'),
  ('50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '40000000-0000-4000-8000-000000000040', 1, current_setting('t.cleo')::uuid, 'agent', '{}', '{}', repeat('c', 64), 'received');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select submissions::int || '/' || review::int from public.survey_team_progress('40000000-0000-4000-8000-000000000040')
  where agent_id = current_setting('t.ali')::uuid), '2/1', 'chercheur : fiches reçues et à vérifier par enquêteur');

-- ---------------------------------------------------------------- téléphone du superviseur
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select role::text from public.claim_field_access(current_setting('t.sam_code'))), 'supervisor', 'Sam : connecté par code');
select is((select string_agg(enumerator_name || ':' || submissions, ',' order by enumerator_name) from public.field_my_teams()), 'Ali:2',
  'Sam : seulement son équipe (Ali), avec ses fiches');
select is((select count(*)::int from public.survey_supervisors), 0, 'téléphone : aucune lecture directe des équipes');
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select role::text from public.claim_field_access(current_setting('t.tia_code'))), 'supervisor', 'Tia : connectée par code');
select is((select string_agg(enumerator_name || ':' || submissions, ',' order by enumerator_name) from public.field_my_teams()), 'Ben:0,Cléo:1',
  'Tia : son équipe dans la même enquête (Ben, Cléo)');
reset role;

-- ---------------------------------------------------------------- retrait d'un superviseur
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ delete from public.survey_supervisors where survey_id = '40000000-0000-4000-8000-000000000040'
  and agent_id = current_setting('t.sam')::uuid $$, 'Sam retiré de l''enquête');
select is((select count(*)::int from public.survey_assignments where survey_id = '40000000-0000-4000-8000-000000000040' and agent_id = current_setting('t.ali')::uuid
  and supervisor_id is null), 1, 'Ali garde l''enquête, sans superviseur');
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select count(*)::int from public.field_my_teams()), 0, 'Sam : plus d''équipe sur son téléphone');
reset role;

select * from finish();
rollback;
