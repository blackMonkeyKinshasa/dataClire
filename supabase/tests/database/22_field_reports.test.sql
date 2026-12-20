-- Signalements de terrain et information du superviseur (migration 20261228090000).
-- Acteurs : Bob (owner), Erin (analyst) ; Sam (superviseur d'Ali), Tia (superviseure de
-- Cléo), Ali et Cléo (enquêteurs) ; sessions anonymes de téléphone pour Sam, Tia, Ali.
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
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-reports');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002'),
  ('41000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Écoles', 'open', 'b0000000-0000-4000-8000-000000000002');
insert into public.survey_versions (org_id, survey_id, version, definition, signature, published_by) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', 1,
   '{"questions": [{"id": "q1", "name": "age", "label": "Âge en mois", "type": "integer"}, {"id": "q2", "name": "poids", "label": "Poids", "type": "decimal"}]}'::jsonb,
   'sig', 'b0000000-0000-4000-8000-000000000002');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select set_config('t.sam_code', access_code, true), set_config('t.sam', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Sam', 'supervisor');
select set_config('t.tia_code', access_code, true), set_config('t.tia', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Tia', 'supervisor');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.cleo', agent_id::text, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Cléo');
\o
insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.tia')::uuid);
insert into public.survey_assignments (org_id, survey_id, agent_id, supervisor_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid, current_setting('t.sam')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.cleo')::uuid, current_setting('t.tia')::uuid);
reset role;

insert into public.submissions (id, org_id, project_id, survey_id, version, agent_id, source, answers, payload, checksum, status) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '40000000-0000-4000-8000-000000000040', 1, current_setting('t.ali')::uuid, 'agent', '{"age": 70.25}', '{}', repeat('a', 64), 'received'),
  ('50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '40000000-0000-4000-8000-000000000040', 1, current_setting('t.cleo')::uuid, 'agent', '{}', '{}', repeat('c', 64), 'received');

-- ---------------------------------------------------------------- l'enquêteur signale
set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.ali_code'));
\o
select lives_ok($$ select public.field_report('70000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 'refusal',
  'Ménage 12 : refus du chef de ménage') $$, 'Ali signale un refus');
select is((select public.field_report('70000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 'refusal', 'renvoi')),
  (select public.field_report('70000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 'refusal', 'renvoi')),
  'renvoi après coupure : même signalement');
select throws_ok($$ select public.field_report('70000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000041', 'other', 'x') $$,
  'P0002', null, 'enquête non attribuée : refusée');
select throws_ok($$ select public.field_report('70000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000040', 'party', 'x') $$,
  '22023', null, 'type inconnu : refusé');
select throws_ok($$ select public.field_report('70000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000040', 'other', '   ') $$,
  '22023', null, 'message vide : refusé');
select is((select count(*)::int from public.field_reports), 0, 'téléphone : aucune lecture directe de la table');
select is((select jsonb_array_length(public.field_my_reports())), 1, 'Ali voit son signalement');
select is((select public.field_team_activity()), null, 'un enquêteur n''a pas de vue d''équipe');
select throws_ok($$ select public.field_handle_report((select (public.field_my_reports() -> 0 ->> 'id')::uuid), 'resolved') $$,
  '42501', null, 'un enquêteur ne traite pas un signalement');
reset role;

select is((select supervisor_id from public.field_reports where agent_id = current_setting('t.ali')::uuid), current_setting('t.sam')::uuid,
  'le signalement part chez le superviseur de l''équipe (Sam)');
select is((select count(*)::int from public.notifications where kind = 'collect.field_report' and user_id = 'b0000000-0000-4000-8000-000000000002'),
  1, 'le chercheur est prévenu');
select is((select count(*)::int from public.notifications where kind = 'collect.field_report' and user_id = 'e0000000-0000-4000-8000-000000000005'),
  0, 'l''analyste n''est pas notifié');

-- Demande de correction sur la fiche d'Ali, puis sur celle de Cléo.
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.create_submission_query('50000000-0000-4000-8000-000000000001', array['age'], 'Âge hors de la plage : vérifier le carnet');
select public.create_submission_query('50000000-0000-4000-8000-000000000003', array['poids'], 'Poids à confirmer');
\o

-- ---------------------------------------------------------------- téléphone du superviseur
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.sam_code'));
\o
select is((select jsonb_array_length(public.field_team_activity() -> 'reports')), 1, 'Sam : le signalement de son équipe');
select is((select public.field_team_activity() -> 'reports' -> 0 ->> 'agentName'), 'Ali', 'Sam : signalé par Ali');
select is((select jsonb_array_length(public.field_team_activity() -> 'queries')), 1, 'Sam : seulement la demande sur la fiche d''Ali');
select is((select public.field_team_activity() -> 'queries' -> 0 -> 'questions'), '["Âge en mois"]'::jsonb, 'Sam : libellé de la question, pas la valeur');
select ok(not (select public.field_team_activity()::text like '%70.25%'), 'Sam : aucune réponse de la fiche (valeur 70.25)');
select is((select public.field_handle_report((select (public.field_team_activity() -> 'reports' -> 0 ->> 'id')::uuid), 'resolved', 'Ménage remplacé par le 13')),
  'resolved', 'Sam règle le signalement');

set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.tia_code'));
\o
select is((select jsonb_array_length(public.field_team_activity() -> 'reports')), 0, 'Tia : rien de l''équipe de Sam');
select is((select public.field_team_activity() -> 'queries' -> 0 ->> 'message'), 'Poids à confirmer', 'Tia : la demande sur la fiche de Cléo');
select throws_ok($$ select public.field_handle_report((select id from public.field_reports limit 1), 'seen') $$,
  'P0002', null, 'Tia ne traite pas le signalement de l''équipe de Sam');

-- Ali voit la suite donnée.
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select public.field_my_reports() -> 0 ->> 'note'), 'Ménage remplacé par le 13', 'Ali : note du superviseur');

-- ---------------------------------------------------------------- côté chercheur
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.field_reports), 1, 'analyste : lit les signalements');
select throws_ok($$ select public.handle_field_report((select id from public.field_reports limit 1), 'open') $$,
  'P0002', null, 'analyste : ne les traite pas');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select public.handle_field_report((select id from public.field_reports limit 1), 'open', 'À revoir')), 'open', 'chercheur : rouvre');
select is((select handled_at from public.field_reports limit 1), null, 'rouvert : plus de date de traitement');
select throws_ok($$ update public.field_reports set status = 'resolved' $$, '42501', null, 'aucune écriture directe');
set local role anon;
select throws_ok($$ select public.field_team_activity() $$, '42501', null, 'anonyme sans compte : refusé');
reset role;

select * from finish();
rollback;
