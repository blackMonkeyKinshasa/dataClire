-- Gestion financière (migration 20261227090000, ADR 0021).
-- Acteurs : Alice (owner), Adam (admin), Bob (researcher), Erin (analyst), Dave (extérieur).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false),
  ('a1000000-0000-4000-8000-000000000011', 'adam@example.org', false),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-finance');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'a1000000-0000-4000-8000-000000000011', 'admin'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Enquête', 'a0000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Autre', 'a0000000-0000-4000-8000-000000000001');
insert into public.project_budgets (org_id, project_id, currency) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'USD');

-- ---------------------------------------------------------------- chercheur : saisie
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select lives_ok($$ update public.project_budgets set starts_on = '2027-01-01', ends_on = '2027-06-30', approval_threshold = 500
  where project_id = '20000000-0000-4000-8000-000000000020' $$, 'chercheur : période du projet et seuil d''approbation');
select throws_ok($$ update public.project_budgets set ends_on = '2026-12-01' where project_id = '20000000-0000-4000-8000-000000000020' $$,
  '23514', null, 'fin avant le début : refusé');

select lives_ok($$ insert into public.funding_sources (org_id, project_id, name, kind, reference, amount, indirect_rate, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   'Fondation Santé', 'grant', 'CONV-2027-01', 10000, 7, 'b0000000-0000-4000-8000-000000000002') $$, 'chercheur : ajoute un bailleur');
reset role;
update public.funding_sources set id = '50000000-0000-4000-8000-000000000050' where name = 'Fondation Santé';
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ insert into public.funding_sources (org_id, project_id, name, amount, indirect_rate, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Trop', 100, 80, 'b0000000-0000-4000-8000-000000000002') $$,
  '23514', null, 'frais de gestion au-delà de 50 % : refusé');
select throws_ok($$ insert into public.funding_sources (org_id, project_id, name, amount, kind, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'X', 100, 'gift', 'b0000000-0000-4000-8000-000000000002') $$,
  '23514', null, 'type de financement inconnu : refusé');

select lives_ok($$ insert into public.funding_tranches (org_id, project_id, funding_id, label, expected_on, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '50000000-0000-4000-8000-000000000050', 'Tranche 1', '2027-01-15', 6000, 'b0000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   '50000000-0000-4000-8000-000000000050', 'Tranche 2', '2027-04-15', 4000, 'b0000000-0000-4000-8000-000000000002') $$,
  'chercheur : échéancier des versements');
reset role;
update public.funding_tranches set id = '51000000-0000-4000-8000-000000000051' where label = 'Tranche 1';
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ update public.funding_tranches set received_on = '2027-01-20' where id = '51000000-0000-4000-8000-000000000051' $$,
  '23514', null, 'versement reçu sans montant : refusé');
select lives_ok($$ update public.funding_tranches set received_on = '2027-01-20', received_amount = 6000
  where id = '51000000-0000-4000-8000-000000000051' $$, 'versement reçu : date et montant');
select throws_ok($$ insert into public.funding_tranches (org_id, project_id, funding_id, expected_on, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', '50000000-0000-4000-8000-000000000050',
   '2027-02-01', 10, 'b0000000-0000-4000-8000-000000000002') $$, '23503', null, 'versement rattaché au bailleur d''un autre projet : refusé');

select lives_ok($$ insert into public.budget_lines (org_id, project_id, category, label, quantity, unit_cost, funding_id, starts_on, ends_on, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   'salary', 'Enquêteurs', 10, 600, '50000000-0000-4000-8000-000000000050', '2027-02-01', '2027-04-30', 'b0000000-0000-4000-8000-000000000002') $$,
  'chercheur : prévision financée et étalée sur trois mois');
select lives_ok($$ insert into public.budget_lines (org_id, project_id, category, label, units, duration, duration_unit, quantity, unit_cost, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'salary', 'Avec durée', 12, 20, 'day', 240, 15, 'b0000000-0000-4000-8000-000000000002') $$, 'prévision : 12 personnes × 20 jours');
select is((select amount from public.budget_lines where label = 'Avec durée'), 3600.00, 'montant = nombre × durée × coût');
select throws_ok($$ insert into public.budget_lines (org_id, project_id, category, label, units, duration, duration_unit, quantity, unit_cost, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'salary', 'Faux', 12, 20, 'day', 999, 15, 'b0000000-0000-4000-8000-000000000002') $$, '23514', null, 'quantité différente de nombre × durée : refusée');
select throws_ok($$ insert into public.budget_lines (org_id, project_id, category, label, units, quantity, unit_cost, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'salary', 'Faux', 12, 12, 15, 'b0000000-0000-4000-8000-000000000002') $$, '23514', null, 'durée incomplète : refusée');
select lives_ok($$ insert into public.budget_lines (org_id, project_id, category, label, units, duration, duration_unit, quantity, unit_cost, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'litre', 'Avec unités', 2, 3, 'lump_sum', 6, 15, 'b0000000-0000-4000-8000-000000000002') $$, 'prévision : unités litre et forfait');
delete from public.budget_lines where label in ('Avec durée', 'Avec unités');
reset role;
update public.budget_lines set id = '60000000-0000-4000-8000-000000000060' where label = 'Enquêteurs';
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ insert into public.budget_lines (org_id, project_id, category, label, unit_cost, starts_on, ends_on, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'other', 'X', 1, '2027-03-01', '2027-02-01',
   'b0000000-0000-4000-8000-000000000002') $$, '23514', null, 'période de prévision inversée : refusée');

select throws_ok($$ insert into public.project_expenses (org_id, project_id, category, label, amount, approved_by, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'other', 'Auto', 10,
   'b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002') $$,
  '42501', null, 'chercheur : ne peut pas s''approuver à la saisie');
select lives_ok($$ insert into public.project_expenses (org_id, project_id, category, label, amount, spent_on, funding_id, status, created_by)
  values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   'salary', 'Paie février', 2000, '2027-02-28', '50000000-0000-4000-8000-000000000050', 'committed',
   'b0000000-0000-4000-8000-000000000002') $$,
  'chercheur : dépense engagée, financée par le bailleur');
reset role;
update public.project_expenses set id = '70000000-0000-4000-8000-000000000070' where label = 'Paie février';
insert into public.project_expenses (org_id, project_id, category, label, amount, approved_by, approved_at, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'other', 'Service', 5,
   'a1000000-0000-4000-8000-000000000011', now(), 'b0000000-0000-4000-8000-000000000002');
select is((select approved_by from public.project_expenses where label = 'Service'), null,
  'approbation glissée à la saisie (même par le service) : ignorée');
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ update public.project_expenses set approved_at = now() where id = '70000000-0000-4000-8000-000000000070' $$,
  '42501', null, 'chercheur : ne peut pas écrire l''approbation directement');
select throws_ok($$ update public.project_expenses set status = 'cancelled' where id = '70000000-0000-4000-8000-000000000070' $$,
  '23514', null, 'statut inconnu : refusé');
select throws_ok($$ select public.approve_expense('70000000-0000-4000-8000-000000000070') $$, '42501', null,
  'chercheur : ne peut pas approuver');

-- ---------------------------------------------------------------- administrateur : approbation
set local request.jwt.claims to '{"sub": "a1000000-0000-4000-8000-000000000011", "role": "authenticated"}';
select lives_ok($$ select public.approve_expense('70000000-0000-4000-8000-000000000070') $$, 'admin : approuve la dépense d''un autre');
select is((select approved_by from public.project_expenses where id = '70000000-0000-4000-8000-000000000070'),
  'a1000000-0000-4000-8000-000000000011'::uuid, 'approbation enregistrée');
select ok(exists (select 1 from public.audit_logs where action = 'budget.expense_approved'), 'approbation journalisée');
select lives_ok($$ update public.project_expenses set status = 'paid' where id = '70000000-0000-4000-8000-000000000070' $$,
  'paiement d''une dépense engagée');
select isnt((select approved_at from public.project_expenses where id = '70000000-0000-4000-8000-000000000070'), null,
  'passer à « payée » garde l''approbation');
select lives_ok($$ update public.project_expenses set amount = 2500 where id = '70000000-0000-4000-8000-000000000070' $$, 'montant corrigé');
select is((select approved_at from public.project_expenses where id = '70000000-0000-4000-8000-000000000070'), null,
  'montant modifié : approbation annulée');

reset role;
insert into public.project_expenses (id, org_id, project_id, category, label, amount, created_by) values
  ('71000000-0000-4000-8000-000000000071', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   'transport', 'Carburant', 900, 'a1000000-0000-4000-8000-000000000011');
set local role authenticated;
set local request.jwt.claims to '{"sub": "a1000000-0000-4000-8000-000000000011", "role": "authenticated"}';
select throws_ok($$ select public.approve_expense('71000000-0000-4000-8000-000000000071') $$, '42501',
  'Séparation des tâches : la personne qui a saisi la dépense ne peut pas l''approuver', 'admin : n''approuve pas sa propre dépense');
select is((select status from public.project_expenses where id = '71000000-0000-4000-8000-000000000071'), 'paid',
  'dépense sans statut : payée par défaut (budget existant inchangé)');

-- ---------------------------------------------------------------- lecture
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.funding_sources), 0, 'analyste : ne voit pas le financement');
select is((select count(*)::int from public.funding_tranches), 0, 'analyste : ne voit pas les versements');
select throws_ok($$ select public.approve_expense('70000000-0000-4000-8000-000000000070') $$, 'P0002', null, 'analyste : dépense introuvable');
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.funding_sources), 0, 'extérieur : rien');
select throws_ok($$ insert into public.funding_sources (org_id, project_id, name, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Pirate', 1, 'd0000000-0000-4000-8000-000000000004') $$,
  '42501', null, 'extérieur : ne peut pas ajouter de financement');
set local role anon;
select throws_ok($$ select public.approve_expense('70000000-0000-4000-8000-000000000070') $$, '42501', null, 'anonyme : refusé');

-- ---------------------------------------------------------------- suppressions
reset role;
select ok(exists (select 1 from public.audit_logs where action = 'budget.tranche_changed'), 'versements journalisés');
delete from public.funding_sources where id = '50000000-0000-4000-8000-000000000050';
select is((select count(*)::int from public.funding_tranches), 0, 'bailleur supprimé : ses versements aussi');
select is((select funding_id from public.budget_lines where id = '60000000-0000-4000-8000-000000000060'), null,
  'bailleur supprimé : la prévision reste, sans source');
select is((select funding_id from public.project_expenses where id = '70000000-0000-4000-8000-000000000070'), null,
  'bailleur supprimé : la dépense reste, sans source');

select * from finish();
rollback;
