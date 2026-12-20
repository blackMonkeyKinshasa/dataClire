-- Rapports de mission des superviseurs (migration 20261230090000).
-- Acteurs : Bob (owner), Rita (researcher), Erin (analyst) ; Sam (superviseur, téléphone
-- f1), Ali (enquêteur, téléphone f3), Tia (superviseure, téléphone f2).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('c0000000-0000-4000-8000-000000000003', 'rita@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-rapports');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002');
insert into public.project_budgets (org_id, project_id, currency)
values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'CDF');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select set_config('t.sam_code', access_code, true), set_config('t.sam', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Sam', 'supervisor');
select set_config('t.tia_code', access_code, true), set_config('t.tia', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Tia', 'supervisor');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
\o
\o
reset role;
insert into public.field_missions (org_id, project_id, agent_id, title, place, starts_on, ends_on, budget, created_by)
values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.sam')::uuid,
        'Mbandaka vague 1', 'Mbandaka', current_date - 10, current_date + 10, 1500000, 'c0000000-0000-4000-8000-000000000003');
select set_config('t.mission', (select id::text from public.field_missions where title = 'Mbandaka vague 1'), true);

-- ---------------------------------------------------------------- téléphone de Sam
set local role authenticated;
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.sam_code'));
\o
select lives_ok($$ select public.field_mission_report('90000000-0000-4000-8000-000000000001', current_setting('t.mission')::uuid,
  'interim', current_date - 10, current_date, '12 ménages enquêtés à Bikoro', '80 % de l''échantillon', 'Pluie : routes coupées', 'Prévoir une pirogue') $$,
  'Sam envoie un rapport intermédiaire');
select is((select public.field_mission_report('90000000-0000-4000-8000-000000000001', current_setting('t.mission')::uuid,
  'interim', current_date - 10, current_date, 'renvoi', '', '', '')),
  (select public.field_my_missions() -> 0 -> 'reports' -> 0 ->> 'id')::uuid, 'renvoi après coupure : même rapport');
select is((select jsonb_array_length(public.field_my_missions() -> 0 -> 'reports')), 1, 'pas de doublon');
select is((select public.field_my_missions() -> 0 -> 'reports' -> 0 ->> 'activities'), '12 ménages enquêtés à Bikoro', 'texte d''origine gardé');
select set_config('t.report', (select public.field_my_missions() -> 0 -> 'reports' -> 0 ->> 'id'), true);
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'interim', current_date - 10, current_date, '   ') $$, '22023', null, 'activités obligatoires');
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'bilan', current_date - 10, current_date, 'x') $$, '22023', null, 'type inconnu refusé');
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'final', current_date, current_date - 1, 'x') $$, '22023', null, 'période inversée refusée');
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'final', current_date - 1, current_date + 5, 'x') $$, '22023', null, 'période dans le futur refusée');
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'interim', current_date - 10, current_date, 'modifié', '', '', '', current_setting('t.report')::uuid) $$,
  '22023', null, 'rapport en attente d''examen : pas modifiable');
select throws_ok($$ insert into public.mission_reports (org_id, project_id, mission_id, agent_id, client_id, period_start, period_end, activities)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.mission')::uuid,
          current_setting('t.sam')::uuid, gen_random_uuid(), current_date, current_date, 'x') $$,
  '42501', null, 'le téléphone n''écrit pas la table');

-- Tia, autre superviseure : ni la mission ni le rapport de Sam.
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.tia_code'));
\o
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'interim', current_date - 1, current_date, 'x') $$, 'P0002', null, 'Tia : pas sur la mission de Sam');
select is((select jsonb_array_length(public.field_my_missions())), 0, 'Tia : ne voit pas la mission de Sam');

-- ---------------------------------------------------------------- notification, lecture
reset role;
select is((select count(*)::int from public.notifications n where n.user_id = 'c0000000-0000-4000-8000-000000000003'
  and n.kind = 'budget.mission_report'), 1, 'chercheuse notifiée');
select is((select count(*)::int from public.notifications n where n.user_id = 'e0000000-0000-4000-8000-000000000005'
  and n.kind = 'budget.mission_report'), 0, 'analyste non notifiée');
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.mission_reports), 0, 'analyste : ne lit pas les rapports');
select throws_ok($$ select public.review_mission_report(current_setting('t.report')::uuid, true) $$, 'P0002', null, 'analyste : n''examine pas');

-- ---------------------------------------------------------------- examen par la chercheuse
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.mission_reports), 1, 'chercheuse : lit le rapport');
select throws_ok($$ select public.review_mission_report(current_setting('t.report')::uuid, false, '  ') $$,
  '22023', null, 'compléments : motif obligatoire');
select is((select public.review_mission_report(current_setting('t.report')::uuid, false, 'Ajoutez le nombre de refus')),
  'changes_requested', 'compléments demandés');
select throws_ok($$ select public.review_mission_report(current_setting('t.report')::uuid, true) $$,
  '22023', null, 'déjà examiné');
select throws_ok($$ update public.mission_reports set status = 'approved' $$, '42501', null, 'l''état ne s''écrit pas directement');

-- Sam complète et renvoie.
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select public.field_my_missions() -> 0 -> 'reports' -> 0 ->> 'note'), 'Ajoutez le nombre de refus', 'Sam voit la demande');
select lives_ok($$ select public.field_mission_report('90000000-0000-4000-8000-000000000002', current_setting('t.mission')::uuid,
  'interim', current_date - 10, current_date, '12 ménages enquêtés à Bikoro, 2 refus', '80 %', 'Pluie', 'Pirogue',
  current_setting('t.report')::uuid) $$, 'Sam renvoie le rapport complété');
select is((select public.field_my_missions() -> 0 -> 'reports' -> 0 ->> 'status'), 'submitted', 'de nouveau à examiner');
select is((select (public.field_my_missions() -> 0 -> 'reports' -> 0 ->> 'revision')::int), 2, 'révision 2');
select is((select jsonb_array_length(public.field_my_missions() -> 0 -> 'reports')), 1, 'toujours un seul rapport');

reset role;
select is((select count(*)::int from public.notifications n where n.user_id = 'c0000000-0000-4000-8000-000000000003'
  and n.kind = 'budget.mission_report'), 1, 'renvoi : notification regroupée (non lue)');
set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select public.review_mission_report(current_setting('t.report')::uuid, true, 'Merci')), 'approved', 'rapport approuvé');
reset role;
select is((select count(*)::int from public.audit_logs where action like 'budget.mission_report_%'), 2, 'examens journalisés');
set local role authenticated;

-- Rapport final après la clôture : toujours possible.
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select public.close_mission(current_setting('t.mission')::uuid, 0, '')), 'closed', 'mission clôturée');
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select lives_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'final', current_date - 10, current_date, 'Bilan : 40 ménages') $$, 'rapport final après la clôture');

set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select throws_ok($$ select public.field_mission_report(gen_random_uuid(), current_setting('t.mission')::uuid,
  'final', current_date - 1, current_date, 'x') $$, '42501', null, 'anonyme sans code : refusé');
reset role;

select * from finish();
rollback;
