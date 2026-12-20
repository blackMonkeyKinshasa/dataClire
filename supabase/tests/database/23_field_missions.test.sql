-- Missions de terrain des superviseurs (migration 20261229090000).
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
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-missions');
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
reset role;
insert into public.budget_lines (id, org_id, project_id, category, label, quantity, unit_cost, created_by)
values ('30000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
        'per_diem', 'Per diem supervision', 1, 2000000, 'b0000000-0000-4000-8000-000000000002');

-- ---------------------------------------------------------------- création
set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$ insert into public.field_missions (org_id, project_id, agent_id, title, place, starts_on, ends_on, budget, line_id, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.sam')::uuid,
          'Mbandaka vague 1', 'Mbandaka', '2026-12-01', '2026-12-31', 1500000, '30000000-0000-4000-8000-000000000030',
          'c0000000-0000-4000-8000-000000000003') $$, 'chercheuse : mission confiée à Sam');
select throws_ok($$ insert into public.field_missions (org_id, project_id, agent_id, title, starts_on, ends_on, budget, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.ali')::uuid,
          'X', '2026-12-01', '2026-12-31', 10, 'c0000000-0000-4000-8000-000000000003') $$,
  '22023', null, 'un enquêteur ne reçoit pas de mission');
select throws_ok($$ insert into public.field_missions (org_id, project_id, agent_id, title, starts_on, ends_on, budget, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.sam')::uuid,
          'X', '2026-12-31', '2026-12-01', 10, 'c0000000-0000-4000-8000-000000000003') $$,
  '23514', null, 'dates inversées : refusées');
select throws_ok($$ insert into public.field_missions (org_id, project_id, agent_id, title, starts_on, ends_on, budget, status, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.sam')::uuid,
          'X', '2026-12-01', '2026-12-31', 10, 'closed', 'c0000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'l''état ne s''écrit pas directement');
select set_config('t.mission', (select id::text from public.field_missions where title = 'Mbandaka vague 1'), true);
select lives_ok($$ insert into public.mission_advances (org_id, project_id, mission_id, amount, given_on, method, reference, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.mission')::uuid,
          600000, '2026-12-01', 'mobile_money', 'MPESA-123', 'c0000000-0000-4000-8000-000000000003') $$, 'avance remise par mobile money');
reset role;
select is((select count(*)::int from public.audit_logs where action in ('budget.mission_added', 'budget.mission_advance_added')), 2,
  'mission et avance journalisées');
set local role authenticated;

set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.field_missions), 0, 'analyste : ne voit pas les missions');

-- ---------------------------------------------------------------- téléphone de Sam
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.sam_code'));
\o
select is((select public.field_my_missions() -> 0 ->> 'title'), 'Mbandaka vague 1', 'Sam voit sa mission');
select is((select (public.field_my_missions() -> 0 ->> 'advanced')::numeric), 600000::numeric, 'Sam : avance reçue');
select is((select public.field_my_missions() -> 0 ->> 'currency'), 'CDF', 'Sam : devise du projet');
select lives_ok($$ select public.field_mission_expense('80000000-0000-4000-8000-000000000001', current_setting('t.mission')::uuid,
  current_date, 'transport', 'Moto Mbandaka - Bikoro', 45000, 'Taxi-moto Jean') $$, 'Sam déclare un transport');
select is((select public.field_mission_expense('80000000-0000-4000-8000-000000000001', current_setting('t.mission')::uuid,
  current_date, 'transport', 'renvoi', 1, '')), (select public.field_mission_expense('80000000-0000-4000-8000-000000000001',
  current_setting('t.mission')::uuid, current_date, 'transport', 'renvoi', 1, '')), 'renvoi après coupure : même dépense');
select lives_ok($$ select public.field_mission_expense('80000000-0000-4000-8000-000000000002', current_setting('t.mission')::uuid,
  current_date, 'lodging', 'Hôtel 2 nuits', 80000, '') $$, 'Sam déclare l''hébergement');
select lives_ok($$ select public.field_mission_expense('80000000-0000-4000-8000-000000000003', current_setting('t.mission')::uuid,
  current_date, 'other', 'Saisie en double', 5000, '') $$, 'dépense saisie par erreur');
select is((select public.field_withdraw_mission_expense((select (e ->> 'id')::uuid from jsonb_array_elements(public.field_my_missions() -> 0 -> 'expenses') e
  where e ->> 'label' = 'Saisie en double'))), 'withdrawn', 'Sam retire sa dépense en double');
select throws_ok($$ select public.field_mission_expense('80000000-0000-4000-8000-000000000004', current_setting('t.mission')::uuid,
  current_date + 10, 'other', 'Futur', 5, '') $$, '22023', null, 'date dans le futur : refusée');
select throws_ok($$ select public.field_mission_expense('80000000-0000-4000-8000-000000000005', current_setting('t.mission')::uuid,
  current_date, 'other', 'Négatif', -5, '') $$, '22023', null, 'montant négatif : refusé');
select is((select count(*)::int from public.mission_expenses), 0, 'téléphone : aucune lecture directe');
select is((select jsonb_array_length(public.field_my_missions() -> 0 -> 'expenses')), 2, 'Sam : deux dépenses à valider');

set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.tia_code'));
\o
select is((select jsonb_array_length(public.field_my_missions())), 0, 'Tia : pas la mission de Sam');
select throws_ok($$ select public.field_mission_expense('90000000-0000-4000-8000-000000000001', current_setting('t.mission')::uuid,
  current_date, 'other', 'Pas à moi', 5, '') $$, 'P0002', null, 'Tia ne déclare rien sur la mission de Sam');
reset role;

select is((select count(*)::int from public.notifications where kind = 'budget.mission_expense' and user_id = 'b0000000-0000-4000-8000-000000000002'),
  1, 'propriétaire prévenu (notifications regroupées par mission)');

-- ---------------------------------------------------------------- examen par le chercheur
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.review_mission_expense((select id from public.mission_expenses limit 1), true) $$,
  'P0002', null, 'analyste : n''examine pas');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select public.review_mission_expense((select id from public.mission_expenses where label like 'Moto%'), true, '')), 'accepted',
  'transport accepté');
select is((select category::text || ':' || amount || ':' || status || ':' || coalesce(line_id::text, '-') from public.project_expenses),
  'transport:45000.00:paid:30000000-0000-4000-8000-000000000030', 'devient une dépense payée du projet, sur la ligne de la mission');
select ok((select label like 'Mission Mbandaka vague 1 : Moto%' and field_agent_id = current_setting('t.sam')::uuid from public.project_expenses),
  'libellé et superviseur repris');
select throws_ok($$ select public.review_mission_expense((select id from public.mission_expenses where label like 'Moto%'), true) $$,
  '22023', null, 'déjà examinée');
select throws_ok($$ select public.review_mission_expense((select id from public.mission_expenses where label like 'Hôtel%'), false, '') $$,
  '22023', null, 'refus sans motif : impossible');
select throws_ok($$ select public.close_mission(current_setting('t.mission')::uuid, 0) $$, '22023', null,
  'clôture impossible tant qu''une dépense attend');
select is((select public.review_mission_expense((select id from public.mission_expenses where label like 'Hôtel%'), false, 'Facture manquante')),
  'rejected', 'hôtel refusé avec motif');
select is((select public.close_mission(current_setting('t.mission')::uuid, 555000, 'Reliquat rendu en espèces')), 'closed', 'mission clôturée');
select is((select (select sum(amount) from public.mission_advances) - (select sum(amount) from public.mission_expenses where status = 'accepted')
                  - returned_amount from public.field_missions), 0::numeric, 'mission soldée : avances − acceptées − reliquat = 0');
select throws_ok($$ insert into public.mission_advances (org_id, project_id, mission_id, amount, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.mission')::uuid, 10,
          'c0000000-0000-4000-8000-000000000003') $$, '22023', null, 'mission clôturée : plus d''avance');
select throws_ok($$ delete from public.field_missions $$, '22023', null, 'mission avec des dépenses acceptées : pas de suppression');

-- Sam voit les décisions, ne peut plus rien déclarer.
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select e ->> 'note' from jsonb_array_elements(public.field_my_missions() -> 0 -> 'expenses') e where e ->> 'status' = 'rejected'),
  'Facture manquante', 'Sam : motif du refus');
select throws_ok($$ select public.field_mission_expense('80000000-0000-4000-8000-000000000009', current_setting('t.mission')::uuid,
  current_date, 'other', 'Après clôture', 5, '') $$, '22023', null, 'mission clôturée : plus de dépense');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select public.reopen_mission(current_setting('t.mission')::uuid)), 'open', 'mission rouverte');
set local role anon;
select throws_ok($$ select public.field_my_missions() $$, '42501', null, 'anonyme sans compte : refusé');
reset role;

select * from finish();
rollback;
