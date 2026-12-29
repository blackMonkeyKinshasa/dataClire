-- Suivi de patients (migration 20270113090000, ADR 0035) : dossiers, visites importées,
-- visites reçues rangées dans leur dossier, nouveau patient inscrit sur le téléphone.
-- Acteurs : Bob (owner), Erin (analyst), Zoé (autre organisation) ; Ali (infirmière de
-- Mbuyi) et Ben (autre infirmière) sur téléphone.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('c0000000-0000-4000-8000-000000000009', 'zoe@example.org', false),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Clinique', 'clinique-suivi'),
  ('10000000-0000-4000-8000-000000000011', 'team', 'Autre', 'autre-suivi');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('10000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000009', 'owner');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Diabète', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Visite', 'open', 'b0000000-0000-4000-8000-000000000002');

create function pg_temp.send(p_id text, p_answers text) returns jsonb language sql as $$
  select public.receive_submissions(jsonb_build_array(jsonb_build_object('payload', p, 'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex'), 'issues', '[]'::jsonb))) -> 0
  from (select '{"answers":' || p_answers || ',"completedAt":"2027-01-10T10:05:00.000Z","id":"' || p_id
          || '","startedAt":"2027-01-10T10:00:00.000Z","surveyId":"40000000-0000-4000-8000-000000000040","version":1}' as p) x;
$$;
grant execute on function pg_temp.send(text, text) to authenticated;
create function pg_temp.kase(p_code text) returns text language sql as $$
  select current_setting('t.case_' || p_code, true);
$$;
grant execute on function pg_temp.kase(text) to authenticated;

-- ---------------------------------------------------------------- réglages et import
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.publish_survey_version('40000000-0000-4000-8000-000000000040',
  '{"questions": [{"id": "q1", "name": "glycemie", "type": "decimal", "label": "Glycémie (g/L)"}, {"id": "q2", "name": "poids", "type": "decimal", "label": "Poids (kg)"}]}', 's1');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben_code', access_code, true), set_config('t.ben', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
\o
select lives_ok($$ select public.set_follow_up('40000000-0000-4000-8000-000000000040', true, 30, '{glycemie,poids}') $$, 'suivi activé : tous les 30 jours');
select throws_ok($$ select public.set_follow_up('40000000-0000-4000-8000-000000000040', true, 30, '{"pas un nom"}') $$,
  '22023', null, 'variable suivie invalide refusée');
reset role;
insert into public.survey_assignments (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid);

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.import_follow_up_cases('40000000-0000-4000-8000-000000000040', format('[
  {"code": "P001", "label": "Mbuyi", "attributes": {"sexe": "F", "age": "54"}, "agentId": "%s", "enrolledOn": "2026-06-01"},
  {"code": "P002", "label": "Kalala", "attributes": {"sexe": "M"}},
  {"code": "P003", "label": "Ngalula"}
]', current_setting('t.ali'))::jsonb) -> 'created', '3'::jsonb, 'import : 3 patients');
select is(public.import_follow_up_cases('40000000-0000-4000-8000-000000000040', '[{"code": "P002", "attributes": {"age": "61"}}]') -> 'updated',
  '1'::jsonb, 'réimport : mise à jour sans doublon');
select is((select attributes from public.follow_up_cases where code = 'P002'), '{"sexe": "M", "age": "61"}'::jsonb, 'données de départ complétées');
select is((select label from public.follow_up_cases where code = 'P002'), 'Kalala', 'nom gardé si la colonne est vide');
select throws_ok($$ select public.import_follow_up_cases('40000000-0000-4000-8000-000000000040', '[{"code": "P9", "agentId": "00000000-0000-4000-8000-000000000000"}]') $$,
  'P0002', null, 'responsable hors de l''enquête refusé');
select throws_ok($$ select public.import_follow_up_cases('40000000-0000-4000-8000-000000000040', '[{"code": ""}]') $$,
  '23514', null, 'code vide refusé');
select is(public.import_case_visits('40000000-0000-4000-8000-000000000040', '[
  {"code": "P001", "date": "2026-06-01", "values": {"glycemie": 2.1, "poids": 82}},
  {"code": "P001", "date": "2026-09-01", "values": {"glycemie": 1.6, "poids": 79}},
  {"code": "P002", "date": "2026-08-15", "values": {"glycemie": 1.2}},
  {"code": "INCONNU", "date": "2026-08-15", "values": {"glycemie": 1}}
]') , '{"added": 3, "unknown": ["INCONNU"]}'::jsonb, 'visites passées : 3 ajoutées, code inconnu signalé');
select is(public.import_case_visits('40000000-0000-4000-8000-000000000040', '[{"code": "P001", "date": "2026-06-01", "values": {"glycemie": 2.1, "poids": 82}}]') -> 'added',
  '0'::jsonb, 'même visite réimportée : ignorée');
reset role;
select count(set_config('t.case_' || code, id::text, true)) from public.follow_up_cases;

set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.follow_up_cases), 3, 'analyste : lit les dossiers');
select is((select count(*)::int from public.case_visits), 3, 'analyste : lit les visites importées');
select throws_ok($$ select public.import_follow_up_cases('40000000-0000-4000-8000-000000000040', '[{"code": "X"}]') $$,
  '42501', null, 'analyste : n''importe pas');
select throws_ok($$ select public.set_case_status(pg_temp.kase('P003')::uuid, 'closed') $$, '42501', null, 'analyste : ne clôt pas');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select is((select count(*)::int from public.follow_up_cases), 0, 'autre organisation : aucun dossier');
select is((select count(*)::int from public.case_visits), 0, 'autre organisation : aucune visite');
select throws_ok($$ select * from public.follow_up_overview('40000000-0000-4000-8000-000000000040') $$, '42501', null, 'autre organisation : pas d''aperçu');
select throws_ok($$ select * from public.case_timeline(pg_temp.kase('P001')::uuid) $$, 'P0002', null, 'autre organisation : pas d''historique');
reset role;

set local role anon;
select throws_ok($$ select * from public.follow_up_overview('40000000-0000-4000-8000-000000000040') $$, '42501', null, 'anon : aucun accès');
reset role;

-- ---------------------------------------------------------------- téléphone
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ali_code'))), 'Ali', 'Ali : connectée');
select results_eq($$ select days, keys from public.field_follow_up_surveys() $$, $$ values (30, '{glycemie,poids}'::text[]) $$, 'téléphone : rythme et variables suivies');
select results_eq($$ select code, visits, last_visit, last_values from public.field_my_cases() order by code $$,
  $$ values ('P001'::text, 2, '2026-09-01'::date, '{"glycemie": 1.6, "poids": 79}'::jsonb),
            ('P002', 1, '2026-08-15'::date, '{"glycemie": 1.2}'::jsonb),
            ('P003', 0, null::date, '{}'::jsonb) $$,
  'Ali : ses patients et ceux sans responsable, avec les dernières valeurs');
select is((select count(*)::int from public.follow_up_cases), 0, 'téléphone : aucune lecture directe des dossiers');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', format('{"glycemie": 1.4, "poids": 78, "_case": "%s"}', pg_temp.kase('P001'))) ->> 'status',
  'stored', 'visite de son patient : reçue');
select is(pg_temp.send('50000000-0000-4000-8000-000000000002', '{"glycemie": 1.3}') ->> 'status', 'review', 'visite sans patient : à vérifier');
select is(pg_temp.send('50000000-0000-4000-8000-000000000003', '{"glycemie": 1.3, "_case": "60000000-0000-4000-8000-000000000099", "_case_code": "N001", "_case_label": "Ilunga"}') ->> 'status',
  'stored', 'nouveau patient inscrit sur le téléphone : reçu');
select is(pg_temp.send('50000000-0000-4000-8000-000000000004', '{"glycemie": 1.3, "_case": "60000000-0000-4000-8000-000000000098", "_case_code": "P002"}') ->> 'status',
  'review', 'nouveau patient avec un code déjà pris : rangé dans ce dossier, à vérifier');
select is(pg_temp.send('50000000-0000-4000-8000-000000000005', '{"glycemie": 1.3, "_case": "pas-un-dossier"}') ->> 'status', 'review', 'dossier inconnu : à vérifier');
reset role;

select results_eq($$ select code, label, agent_id::text, enrolled_by_agent::text from public.follow_up_cases where code = 'N001' $$,
  $$ values ('N001'::text, 'Ilunga'::text, current_setting('t.ali'), current_setting('t.ali')) $$, 'nouveau dossier créé pour Ali');
select is((select case_id::text from public.submissions where id = '50000000-0000-4000-8000-000000000004'), pg_temp.kase('P002'), 'code déjà pris : visite rangée dans P002');
select ok((select server_issues @> '[{"issue": "case_code_exists"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000004'), 'indice : code déjà pris');
select ok((select server_issues @> '[{"issue": "case_missing"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000002'), 'indice : patient manquant');
select ok((select server_issues @> '[{"issue": "unknown_case"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000005'), 'indice : dossier inconnu');

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ben_code'))), 'Ben', 'Ben : connecté');
select results_eq($$ select code from public.field_my_cases() order by code $$, $$ values ('P002'::text), ('P003') $$, 'Ben : ni les patients d''Ali ni le sien');
select is(pg_temp.send('50000000-0000-4000-8000-000000000006', format('{"glycemie": 1.9, "_case": "%s"}', pg_temp.kase('P001'))) ->> 'status',
  'review', 'patient d''une autre infirmière : reçu, à vérifier');
-- Ben ne peut pas déplacer la visite d'Ali en la renvoyant sous son nom.
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', format('{"glycemie": 9, "_case": "%s"}', pg_temp.kase('P003'))) ->> 'status',
  'rejected', 'fiche d''Ali renvoyée par Ben : refusée');
reset role;
select is((select case_id::text from public.submissions where id = '50000000-0000-4000-8000-000000000001'), pg_temp.kase('P001'), 'la visite d''Ali reste dans P001');
select ok((select server_issues @> '[{"issue": "case_not_assigned"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000006'), 'indice : patient d''une autre infirmière');

-- ---------------------------------------------------------------- lecture chercheur
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select results_eq($$ select code, visits, first_values, last_values from public.follow_up_overview('40000000-0000-4000-8000-000000000040') where code = 'P001' $$,
  $$ values ('P001'::text, 4, '{"glycemie": 2.1, "poids": 82}'::jsonb, '{"glycemie": 1.4, "poids": 78}'::jsonb) $$,
  'aperçu : 2 visites importées + 2 reçues, première et dernière valeur');
select results_eq($$ select source, "values" ->> 'glycemie' from public.case_timeline(pg_temp.kase('P001')::uuid) $$,
  $$ values ('import'::text, '2.1'::text), ('import', '1.6'), ('field', '1.4'), ('field', '1.9') $$, 'historique dans l''ordre');
select ok(not exists (select 1 from public.case_timeline((select id from public.follow_up_cases where code = 'N001')) where "values" ? '_case' or "values" ? '_case_code'),
  'historique : clés techniques retirées');
select is((select count(*)::int from public.follow_up_series('40000000-0000-4000-8000-000000000040')), 7, 'séries : 3 visites importées + 4 reçues rangées');
select ok(not exists (select 1 from public.follow_up_series('40000000-0000-4000-8000-000000000040') where "values" - '{glycemie,poids}'::text[] <> '{}'::jsonb),
  'séries : seulement les variables suivies');
reset role;

-- ---------------------------------------------------------------- gestion des dossiers
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ select public.set_case_status(pg_temp.kase('P003')::uuid, 'closed') $$, 'dossier clos');
select throws_ok($$ select public.delete_follow_up_case(pg_temp.kase('P001')::uuid) $$, '55000', null, 'dossier avec visites reçues : suppression refusée');
select lives_ok($$ select public.set_case_agent(pg_temp.kase('P002')::uuid, current_setting('t.ali')::uuid) $$, 'P002 confié à Ali');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select count(*)::int from public.field_my_cases()), 0, 'Ben : plus aucun patient (P002 confié, P003 clos)');
select is(pg_temp.send('50000000-0000-4000-8000-000000000007', format('{"glycemie": 1, "_case": "%s"}', pg_temp.kase('P003'))) ->> 'status', 'review', 'dossier clos : à vérifier');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ select public.delete_follow_up_case(pg_temp.kase('P003')::uuid) $$, '55000', null, 'dossier clos avec une visite reçue : suppression refusée');
select is(public.import_follow_up_cases('40000000-0000-4000-8000-000000000040', '[{"code": "ERREUR"}]') -> 'created', '1'::jsonb, 'dossier importé par erreur');
select lives_ok($$ select public.delete_follow_up_case((select id from public.follow_up_cases where code = 'ERREUR')) $$, 'dossier sans visite reçue : supprimé');
reset role;
select * from finish();
rollback;
