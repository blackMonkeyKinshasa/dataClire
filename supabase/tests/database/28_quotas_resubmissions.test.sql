-- Quotas de fiches et renvoi sans doublon (migration 20270103090000, ADR 0030).
-- Acteurs : Bob (researcher), Erin (analyst) ; Sam (superviseur) encadre Ali et Ben ;
-- Cléo (enquêtrice sans équipe). Téléphones : Sam (f1), Ali (f2), Ben (f3).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-quotas');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Recensement', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002');

-- Fiche prête à envoyer : payload canonique + empreinte, comme le téléphone.
create function pg_temp.fiche(p_id text, p_answers text, p_completed text default '2026-12-14T10:05:00.000Z')
returns jsonb language sql as $$
  select jsonb_build_object('payload', p, 'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex'), 'issues', '[]'::jsonb)
  from (select '{"answers":' || p_answers || ',"completedAt":"' || p_completed || '","id":"' || p_id
          || '","startedAt":"2026-12-14T10:00:00.000Z","surveyId":"40000000-0000-4000-8000-000000000040","version":1}' as p) x;
$$;
grant execute on function pg_temp.fiche(text, text, text) to authenticated;
create function pg_temp.send(p_id text, p_answers text) returns jsonb language sql as $$
  select public.receive_submissions(jsonb_build_array(pg_temp.fiche(p_id, p_answers))) -> 0;
$$;
grant execute on function pg_temp.send(text, text) to authenticated;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.publish_survey_version('40000000-0000-4000-8000-000000000040', '{"questions": [{"id": "q1", "name": "taille", "type": "integer", "label": "Taille du ménage"}]}', 's1');
select set_config('t.sam_code', access_code, true), set_config('t.sam', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Sam', 'supervisor');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben_code', access_code, true), set_config('t.ben', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
select set_config('t.cleo', agent_id::text, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Cléo');
\o
insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.sam')::uuid);
insert into public.survey_assignments (org_id, survey_id, agent_id, supervisor_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid, current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid, current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, null);

-- ---------------------------------------------------------------- quotas réglés par le chercheur
select lives_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.sam')::uuid, 5) $$,
  'chercheur : quota de l''équipe de Sam (5)');
select lives_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid, 3) $$,
  'chercheur : quota d''Ali (3)');
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid, 3) $$,
  '22023', null, 'quota de Ben refusé : 3 + 3 dépasse le quota de l''équipe (5)');
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.sam')::uuid, 2) $$,
  '22023', null, 'quota de Sam trop bas : son équipe a déjà 3 fiches en quotas');
select throws_ok($$ update public.survey_assignments set quota = 50 where agent_id = current_setting('t.ben')::uuid $$,
  '42501', null, 'pas d''écriture directe du quota : seulement par la fonction');
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid, 0) $$,
  '22023', null, 'quota nul ou négatif refusé');
select lives_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, 100) $$,
  'enquêtrice sans équipe : quota libre');
select lives_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, null) $$,
  'quota retiré (null)');
reset role;

-- Un analyste lit mais ne règle pas.
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid, 1) $$,
  '42501', null, 'analyste : ne règle pas les quotas');
reset role;

-- ---------------------------------------------------------------- le superviseur depuis son téléphone
set local role authenticated;
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.sam_code'))), 'Sam', 'Sam : connecté');
select lives_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid, 2) $$,
  'Sam : quota de Ben (2), dans le reste de son équipe');
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid, 3) $$,
  '22023', null, 'Sam : ne dépasse pas le quota de son équipe');
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, 1) $$,
  '42501', null, 'Sam : pas le quota d''une enquêtrice hors de son équipe');
select throws_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.sam')::uuid, 50) $$,
  '42501', null, 'Sam : ne change pas son propre quota');
select results_eq(
  $$ select team_quota, enumerator_name, enumerator_quota from public.field_my_teams() order by enumerator_name $$,
  $$ values (5, 'Ali'::text, 3), (5, 'Ben'::text, 2) $$, 'Sam voit le quota de son équipe et ceux de ses enquêteurs');
reset role;

-- ---------------------------------------------------------------- réception au-delà du quota
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ali_code'))), 'Ali', 'Ali : connecté');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":4}') ->> 'status', 'stored', 'fiche 1/3');
select is(pg_temp.send('50000000-0000-4000-8000-000000000002', '{"taille":5}') ->> 'status', 'stored', 'fiche 2/3');
select is(pg_temp.send('50000000-0000-4000-8000-000000000003', '{"taille":6}') ->> 'status', 'stored', 'fiche 3/3');
select results_eq($$ select quota, received::int from public.field_assigned_surveys() $$, $$ values (3, 3) $$,
  'Ali voit son quota et ses fiches reçues');
select is(pg_temp.send('50000000-0000-4000-8000-000000000004', '{"taille":7}') ->> 'status', 'review',
  'fiche 4 : au-delà du quota, reçue mais à vérifier');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ben_code'))), 'Ben', 'Ben : connecté');
select is(pg_temp.send('50000000-0000-4000-8000-000000000005', '{"taille":2}') ->> 'status', 'stored',
  'Ben : 1re fiche, l''équipe passe à 5 sur 5');
select is(pg_temp.send('50000000-0000-4000-8000-000000000006', '{"taille":3}') ->> 'status', 'review',
  'Ben : 2e fiche, quota de l''équipe atteint → à vérifier');
reset role;

select results_eq(
  $$ select (select string_agg(i ->> 'issue', ',' order by i ->> 'issue') from jsonb_array_elements(server_issues) i)
     from public.submissions where id in ('50000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000006') order by id $$,
  $$ values ('over_quota'::text), ('team_over_quota'::text) $$, 'indices : quota personnel puis quota d''équipe');

-- ---------------------------------------------------------------- renvoi sans doublon
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":4}') ->> 'status', 'duplicate',
  'renvoi identique : déjà reçue');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":8}'),
  '{"id": "50000000-0000-4000-8000-000000000001", "status": "review", "revision": 2}'::jsonb,
  'renvoi corrigé : révision 2 de la même fiche, à vérifier');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":8}') ->> 'status', 'duplicate',
  'renvoi de la correction : déjà reçue');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":4}') ->> 'status', 'duplicate',
  'ancienne version renvoyée (file en retard) : déjà reçue, pas de retour en arrière');
select is(public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000001', '{"taille":8}'),
    pg_temp.fiche('50000000-0000-4000-8000-000000000001', '{"taille":9}'),
    pg_temp.fiche('50000000-0000-4000-8000-000000000001', '{"taille":9}'))) -> 2 ->> 'status', 'duplicate',
  'même lot : la correction n''est écrite qu''une fois');
reset role;

-- Ben ne peut pas réécrire la fiche d'Ali.
set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":1}') ->> 'reason', 'conflict',
  'autre enquêteur, même identifiant : refusé');
reset role;

select is((select count(*)::int from public.submissions), 6, 'aucun doublon : 6 fiches');
select results_eq(
  $$ select revision, answers ->> 'taille', status::text from public.submissions where id = '50000000-0000-4000-8000-000000000001' $$,
  $$ values (3, '9'::text, 'review'::text) $$, 'la fiche porte la dernière correction');
select results_eq(
  $$ select revision, answers ->> 'taille' from public.submission_revisions where submission_id = '50000000-0000-4000-8000-000000000001' order by revision $$,
  $$ values (1, '4'::text), (2, '8'::text) $$, 'les versions remplacées sont gardées');
select ok((select server_issues @> '[{"issue": "resubmitted"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000001'),
  'indice « renvoyée corrigée »');
select ok((select server_issues @> '[{"issue": "over_quota"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000004') ,
  'fiche hors quota : l''indice reste');

-- Correction d'une fiche hors quota : l'indice de quota reste.
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(pg_temp.send('50000000-0000-4000-8000-000000000004', '{"taille":3}') ->> 'status', 'review', 'correction d''une fiche hors quota');
reset role;
select ok((select server_issues @> '[{"issue": "over_quota"}, {"issue": "resubmitted"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000004'),
  'hors quota et corrigée');
select is((select count(*)::int from public.submissions where agent_id = current_setting('t.ali')::uuid), 4,
  'une correction ne compte pas comme une nouvelle fiche dans le quota');

-- Plafond de 20 révisions par fiche.
update public.submissions set revision = 21 where id = '50000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(pg_temp.send('50000000-0000-4000-8000-000000000002', '{"taille":10}') ->> 'reason', 'too_many_revisions', 'au-delà de 20 corrections : refusé');
reset role;

-- ---------------------------------------------------------------- lecture des versions
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.submission_revisions), 3, 'analyste : lit les versions remplacées');
select throws_ok($$ delete from public.submission_revisions $$, '42501', null, 'versions remplacées : jamais supprimées à la main');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select count(*)::int from public.submission_revisions), 0, 'téléphone : ne relit aucune version');
reset role;

-- Équipe : un enquêteur avec quota ne rejoint pas une équipe déjà pleine.
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ select public.set_field_quota('40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, 4) $$, 'Cléo : quota 4');
select throws_ok($$ update public.survey_assignments set supervisor_id = current_setting('t.sam')::uuid where agent_id = current_setting('t.cleo')::uuid $$,
  '22023', null, 'Cléo ne rejoint pas l''équipe de Sam : quota de l''équipe dépassé');
reset role;

select * from finish();
rollback;
