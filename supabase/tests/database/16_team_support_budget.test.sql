-- Équipe, assistance, budget, pseudonymes (migration 20261222090000, ADR 0017).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'olive@example.org', false, '{"full_name": "Olive"}'),
  ('b0000000-0000-4000-8000-000000000002', 'adam@example.org', false, '{"full_name": "Adam"}'),
  ('c0000000-0000-4000-8000-000000000003', 'rita@example.org', false, '{"full_name": "Rita"}'),
  ('d0000000-0000-4000-8000-000000000004', 'ana@example.org', false, '{"full_name": "Ana"}'),
  ('e0000000-0000-4000-8000-000000000005', 'vic@example.org', false, '{"full_name": "Vic"}'),
  ('f0000000-0000-4000-8000-000000000006', 'out@example.org', false, '{"full_name": "Out"}'),
  ('5a000000-0000-4000-8000-000000000007', 'sam@example.org', false, '{"full_name": "Sam Support"}'),
  ('5b000000-0000-4000-8000-000000000008', 'obs@example.org', false, '{"full_name": "Obs"}'),
  ('9a000000-0000-4000-8000-000000000009', null, true, '{}');
insert into public.platform_admins (user_id, role) values
  ('5a000000-0000-4000-8000-000000000007', 'support'),
  ('5b000000-0000-4000-8000-000000000008', 'observer');
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo Budget', 'labo-budget');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'admin'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000004', 'analyst'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'viewer');
insert into public.research_projects (id, org_id, name) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Enquête SMART'),
  ('21000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Autre projet');
insert into public.surveys (id, org_id, project_id, title) values
  ('30000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages'),
  ('31000000-0000-4000-8000-000000000031', '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'Ailleurs');
insert into public.field_agents (id, org_id, project_id, display_name, role) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Jean Mukendi', 'enumerator'),
  ('41000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Marie Kabila', 'supervisor'),
  ('42000000-0000-4000-8000-000000000042', '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'Paul Ailleurs', 'enumerator');

-- ---------------------------------------------------------------- pseudonymes
select matches((select pseudonym from public.field_agents where id = '40000000-0000-4000-8000-000000000040'),
  '^ENQ-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$', 'enquêteur : pseudonyme ENQ-XXXX tiré à la création');
select matches((select pseudonym from public.field_agents where id = '41000000-0000-4000-8000-000000000041'),
  '^SUP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$', 'superviseur : pseudonyme SUP-XXXX');
select ok((select pseudonym not ilike '%jean%' and pseudonym not ilike '%muk%' from public.field_agents where id = '40000000-0000-4000-8000-000000000040'),
  'le pseudonyme ne reprend pas le nom');
create temp table pseudo_before as select pseudonym from public.field_agents where id = '40000000-0000-4000-8000-000000000040';
grant select on pseudo_before to authenticated;
update public.field_agents set pseudonym = 'ENQ-AAAA', display_name = 'Jean M.' where id = '40000000-0000-4000-8000-000000000040';
select is((select pseudonym from public.field_agents where id = '40000000-0000-4000-8000-000000000040'), (select pseudonym from pseudo_before),
  'pseudonyme jamais modifié, même par le service');
insert into public.field_agents (org_id, project_id, display_name, pseudonym) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Choisi', 'ENQ-BBBB');
select isnt((select pseudonym from public.field_agents where display_name = 'Choisi'), 'ENQ-BBBB', 'pseudonyme choisi à l''insertion ignoré');
select is((select count(distinct pseudonym)::int from public.field_agents where project_id = '20000000-0000-4000-8000-000000000020'),
  (select count(*)::int from public.field_agents where project_id = '20000000-0000-4000-8000-000000000020'), 'pseudonymes uniques dans le projet');

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.field_agents), 0, 'analyste : ne voit pas l''équipe de terrain (noms)');
select is((select count(*)::int from public.project_agent_pseudonyms('20000000-0000-4000-8000-000000000020')), 4,
  'analyste : lit les pseudonymes des personnes de l''organisation (ADR 0020)');
select ok((select bool_and(pseudonym ~ '^(ENQ|SUP)-') from public.project_agent_pseudonyms('20000000-0000-4000-8000-000000000020')),
  'pseudonymes seulement, sans nom');
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.project_agent_pseudonyms('20000000-0000-4000-8000-000000000020')), 0, 'lecteur : aucun pseudonyme (pas de fiches)');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok($$ update public.field_agents set pseudonym = 'ENQ-CCCC' where id = '40000000-0000-4000-8000-000000000040' $$,
  '42501', null, 'chercheur : colonne pseudonyme non modifiable');
select is((select pseudonym from public.field_agents where id = '40000000-0000-4000-8000-000000000040'), (select pseudonym from pseudo_before),
  'chercheur : voit le pseudonyme à côté du nom');

-- ---------------------------------------------------------------- rôles en lot
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['d0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000005']::uuid[], 'researcher'), 2,
  'admin : deux membres passent chercheur en une fois');
select is((select count(*)::int from public.organization_members where org_id = '10000000-0000-4000-8000-000000000010' and role = 'researcher'), 3,
  'rôles changés');
select is((select count(*)::int from public.audit_logs where org_id = '10000000-0000-4000-8000-000000000010' and action = 'member.role_changed'), 2,
  'chaque changement journalisé');
select is(public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['d0000000-0000-4000-8000-000000000004']::uuid[], 'researcher'), 0, 'même rôle : rien à changer');
select throws_ok($$ select public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['d0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001']::uuid[], 'viewer') $$,
  '42501', null, 'admin : un propriétaire dans le lot, tout est refusé');
select is((select role::text from public.organization_members where user_id = 'd0000000-0000-4000-8000-000000000004'), 'researcher',
  'lot refusé : aucun rôle modifié (tout ou rien)');
select throws_ok($$ select public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['d0000000-0000-4000-8000-000000000004']::uuid[], 'admin') $$, '42501', null, 'admin : ne nomme pas d''administrateur');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok($$ select public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['e0000000-0000-4000-8000-000000000005']::uuid[], 'viewer') $$, '42501', null, 'chercheur : ne change aucun rôle');
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000005']::uuid[], 'analyst'), 3,
  'propriétaire : change tout le monde, administrateurs compris');
select throws_ok($$ select public.change_member_roles('10000000-0000-4000-8000-000000000010',
  array['a0000000-0000-4000-8000-000000000001']::uuid[], 'viewer') $$, '22023', null, 'dernier propriétaire : refusé');
-- Remise en place pour la suite.
select public.change_member_roles('10000000-0000-4000-8000-000000000010', array['b0000000-0000-4000-8000-000000000002']::uuid[], 'admin');
select public.change_member_roles('10000000-0000-4000-8000-000000000010', array['d0000000-0000-4000-8000-000000000004']::uuid[], 'analyst');
select public.change_member_roles('10000000-0000-4000-8000-000000000010', array['e0000000-0000-4000-8000-000000000005']::uuid[], 'viewer');

-- ---------------------------------------------------------------- tickets
set local request.jwt.claims to '{"sub": "9a000000-0000-4000-8000-000000000009", "role": "authenticated", "is_anonymous": true}';
select throws_ok($$ select public.create_support_ticket('bug', 'Bug téléphone', 'Ça plante') $$, '42501', null, 'session anonyme : pas de ticket');

set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select lives_ok($$ select public.create_support_ticket('chart', 'Graphique en pyramide des âges', 'Pour la population enquêtée', '10000000-0000-4000-8000-000000000010', '/app/graphiques') $$,
  'membre : demande de graphique');
select throws_ok($$ select public.create_support_ticket('bug', 'xy', 'trop court') $$, '23514', null, 'titre trop court refusé');
select throws_ok($$ select public.create_support_ticket('bug', 'Ailleurs', 'corps', '99999999-0000-4000-8000-000000000099') $$, '42501', null,
  'organisation dont on n''est pas membre refusée');
select throws_ok($$ insert into public.support_tickets (created_by, kind, title, body) values ('e0000000-0000-4000-8000-000000000005', 'bug', 'Direct', 'x') $$,
  '42501', null, 'pas d''écriture directe');
select is((select count(*)::int from public.support_tickets), 1, 'l''auteur voit son ticket');
select is((select status::text from public.support_tickets), 'open', 'ticket ouvert');

set local request.jwt.claims to '{"sub": "f0000000-0000-4000-8000-000000000006", "role": "authenticated"}';
select lives_ok($$ select public.create_support_ticket('feature', 'Export SPSS', 'Merci') $$, 'compte sans organisation : demande de fonctionnalité');
select is((select count(*)::int from public.support_tickets), 1, 'chacun ne voit que ses tickets');
select throws_ok($$ select public.reply_support_ticket((select id from public.support_tickets where kind = 'chart'), 'intrus') $$,
  'P0002', null, 'répondre au ticket d''un autre : refusé');
select throws_ok($$ select * from public.platform_support_tickets() $$, '42501', null, 'file de l''équipe réservée');

-- Équipe sans double authentification : refusée.
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000007", "role": "authenticated", "aal": "aal1"}';
select throws_ok($$ select * from public.platform_support_tickets() $$, '42501', null, 'équipe sans double authentification : refusée');

set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000007", "role": "authenticated", "aal": "aal2"}';
select is((select count(*)::int from public.platform_support_tickets()), 2, 'support : voit tous les tickets');
select is((select author_email from public.platform_support_tickets() where kind = 'chart'), 'vic@example.org', 'support : auteur visible');
select is((select org_name from public.platform_support_tickets() where kind = 'chart'), 'Labo Budget', 'support : organisation visible');
select lives_ok($$ select public.reply_support_ticket((select id from public.support_tickets where kind = 'chart'), 'Bonne idée, à l''étude.') $$,
  'support : répond');
select lives_ok($$ select public.reply_support_ticket((select id from public.support_tickets where kind = 'chart'), 'Voir avec l''équipe graphiques', true) $$,
  'support : note interne');
select is((select status::text from public.support_tickets where kind = 'chart'), 'in_progress', 'réponse de l''équipe : en cours');
select is((select awaiting_staff from public.support_tickets where kind = 'chart'), false, 'n''attend plus l''équipe');
select lives_ok($$ select public.platform_update_ticket((select id from public.support_tickets where kind = 'chart'), 'resolved', 'high', true) $$,
  'support : résout, priorise, s''attribue');
select is((select assigned_to from public.support_tickets where kind = 'chart'), '5a000000-0000-4000-8000-000000000007'::uuid, 'ticket attribué');
select ok((select resolved_at is not null from public.support_tickets where kind = 'chart'), 'date de résolution');
select is((select count(*)::int from public.platform_audit_logs where action = 'support.ticket_updated'), 1, 'mise à jour journalisée');

set local request.jwt.claims to '{"sub": "5b000000-0000-4000-8000-000000000008", "role": "authenticated", "aal": "aal2"}';
select is((select count(*)::int from public.platform_support_tickets()), 2, 'observateur : lit la file');
select throws_ok($$ select public.platform_update_ticket((select id from public.support_tickets where kind = 'chart'), 'closed') $$,
  '42501', null, 'observateur : ne traite pas');

set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.support_ticket_thread((select id from public.support_tickets where kind = 'chart'))), 1,
  'auteur : note interne invisible');
select is((select count(*)::int from public.support_ticket_messages), 1, 'auteur : note interne invisible (table)');
select is((select author_name from public.support_ticket_thread((select id from public.support_tickets where kind = 'chart'))), null,
  'auteur : nom de la personne de l''équipe masqué');
select lives_ok($$ select public.reply_support_ticket((select id from public.support_tickets where kind = 'chart'), 'Toujours utile pour moi') $$,
  'auteur : relance');
select is((select status::text from public.support_tickets where kind = 'chart'), 'open', 'relance : ticket rouvert');
select is((select awaiting_staff from public.support_tickets where kind = 'chart'), true, 'relance : attend l''équipe');
select lives_ok($$ select public.close_my_support_ticket((select id from public.support_tickets where kind = 'chart')) $$, 'auteur : ferme');

-- Membre de l'équipe qui écrit lui-même un ticket : sur ce ticket, il est l'auteur.
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000007", "role": "authenticated", "aal": "aal2"}';
select lives_ok($$ select public.create_support_ticket('bug', 'Bug vu par le support', 'Repro') $$, 'support : ouvre son propre ticket');
select lives_ok($$ select public.reply_support_ticket((select id from public.support_tickets where title = 'Bug vu par le support'), 'Note perso', true) $$,
  'support : répond sur son ticket');
select is((select bool_and(not internal and not from_staff) from public.support_ticket_messages
           where ticket_id = (select id from public.support_tickets where title = 'Bug vu par le support')), true,
  'sur son propre ticket, le support répond en auteur (pas de note interne)');
select is((select count(*)::int from public.support_ticket_thread((select id from public.support_tickets where kind = 'chart'))), 3,
  'support : voit le fil complet d''un ticket d''autrui, note interne comprise');
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.reply_support_ticket((select id from public.support_tickets where kind = 'chart'), 'encore') $$,
  '22023', null, 'ticket fermé : plus de réponse');

-- ---------------------------------------------------------------- budget
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$ insert into public.project_budgets (org_id, project_id, currency) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'CDF') $$, 'chercheur : ouvre le budget du projet');
select throws_ok($$ insert into public.project_budgets (org_id, project_id, currency) values
  ('10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'cdf') $$, '23514', null, 'devise ISO en majuscules');
select lives_ok($$ insert into public.budget_lines (org_id, project_id, survey_id, category, label, quantity, unit_cost, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', '30000000-0000-4000-8000-000000000030',
   'salary', 'Enquêteurs : 12 × 20 jours', 240, 25000, 'c0000000-0000-4000-8000-000000000003') $$, 'ligne de prévision');
select is((select amount from public.budget_lines), 6000000.00, 'montant prévu = quantité × coût unitaire');
select lives_ok($$ insert into public.project_expenses (org_id, project_id, survey_id, line_id, field_agent_id, category, label, amount, payee, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', '30000000-0000-4000-8000-000000000030',
   (select id from public.budget_lines limit 1), '40000000-0000-4000-8000-000000000040', 'salary', 'Salaire semaine 1', 125000, 'Jean M.',
   'c0000000-0000-4000-8000-000000000003') $$, 'dépense : salaire d''un enquêteur');
select lives_ok($$ insert into public.project_expenses (org_id, project_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'transport', 'Carburant', 80000, 'c0000000-0000-4000-8000-000000000003') $$,
  'dépense de transport sans enquête');
select throws_ok($$ insert into public.project_expenses (org_id, project_id, survey_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', '31000000-0000-4000-8000-000000000031', 'other', 'x', 1,
   'c0000000-0000-4000-8000-000000000003') $$, '22023', null, 'enquête d''un autre projet refusée');
select throws_ok($$ insert into public.project_expenses (org_id, project_id, field_agent_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'a9000000-0000-4000-8000-000000000099', 'salary', 'x', 1,
   'c0000000-0000-4000-8000-000000000003') $$, '23503', null, 'personne de terrain inconnue de l''organisation refusée');
-- ADR 0020 : les enquêteurs appartiennent à l'organisation, payables sur tous ses projets.
select lives_ok($$ insert into public.project_expenses (org_id, project_id, field_agent_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', '42000000-0000-4000-8000-000000000042', 'salary', 'Renfort', 1,
   'c0000000-0000-4000-8000-000000000003') $$, 'enquêteur d''un autre projet de l''organisation accepté');
select throws_ok($$ insert into public.project_expenses (org_id, project_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'other', 'Négatif', -5, 'c0000000-0000-4000-8000-000000000003') $$,
  '23514', null, 'montant négatif refusé');
select throws_ok($$ insert into public.project_expenses (org_id, project_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'other', 'Au nom d''un autre', 5, 'b0000000-0000-4000-8000-000000000002') $$,
  '42501', null, 'auteur usurpé refusé');
reset role;
select is((select count(*)::int from public.audit_logs where action = 'budget.expense_added'), 3, 'dépenses journalisées');
select is((select (payload ->> 'amount')::numeric from public.audit_logs where action = 'budget.line_added'), 6000000.00, 'montant prévu journalisé');
set local role authenticated;
select lives_ok($$ update public.project_expenses set amount = 90000 where label = 'Carburant' $$, 'chercheur : corrige un montant');
select is((select amount from public.project_expenses where label = 'Carburant'), 90000.00, 'montant corrigé');
select lives_ok($$ delete from public.project_expenses where label = 'Carburant' $$, 'chercheur : supprime une dépense');
reset role;
select is((select count(*)::int from public.audit_logs where action = 'budget.expense_removed'), 1, 'suppression journalisée');
set local role authenticated;

set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.project_expenses), 0, 'analyste : ne voit pas le budget');
select throws_ok($$ insert into public.project_expenses (org_id, project_id, category, label, amount, created_by) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'other', 'x', 1, 'd0000000-0000-4000-8000-000000000004') $$,
  '42501', null, 'analyste : n''écrit pas dans le budget');
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.budget_lines), 0, 'lecteur : ne voit pas le budget');
set local request.jwt.claims to '{"sub": "f0000000-0000-4000-8000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.project_budgets), 0, 'hors organisation : rien');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.project_expenses), 2, 'administrateur : voit le budget');

-- Le budget est à part : supprimer l'enquête garde les dépenses, détachées.
reset role;
delete from public.surveys where id = '30000000-0000-4000-8000-000000000030';
select is((select count(*)::int from public.project_expenses where survey_id is null and label = 'Salaire semaine 1'), 1,
  'enquête supprimée : la dépense reste, détachée');
delete from public.field_agents where id = '40000000-0000-4000-8000-000000000040';
select is((select count(*)::int from public.project_expenses where field_agent_id is null and project_id = '20000000-0000-4000-8000-000000000020'), 1,
  'enquêteur supprimé : la dépense reste, projet conservé');

-- ---------------------------------------------------------------- enquête du budget
reset role;
insert into public.surveys (id, org_id, project_id, title) values
  ('32000000-0000-4000-8000-000000000032', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Suivi');
insert into public.project_budgets (org_id, project_id, currency) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'CDF') on conflict (project_id) do nothing;
set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$ update public.project_budgets set default_survey_id = '32000000-0000-4000-8000-000000000032'
  where project_id = '20000000-0000-4000-8000-000000000020' $$, 'chercheur : enquête du budget');
select throws_ok($$ update public.project_budgets set default_survey_id = '31000000-0000-4000-8000-000000000031'
  where project_id = '20000000-0000-4000-8000-000000000020' $$, '22023', null, 'enquête d''un autre projet : refusée');
reset role;

select * from finish();
rollback;
