-- Isolation multi-tenant et droits par rôle (docs/DATABASE.md §4, docs/SECURITY.md §2).
-- Acteurs : Alice (owner du labo), Bob (researcher, puis admin), Carol (viewer), Dave (extérieur).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', '{"full_name": "Alice"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', '{}'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', '{}'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', '{}');

-- ---------------------------------------------------------------- inscription
select is((select count(*)::int from public.profiles), 4, 'inscription : un profil par compte');
select is((select count(*)::int from public.organizations where kind = 'personal'), 4,
  'inscription : une organisation personnelle par compte');
select is(
  (select role::text from public.organization_members m join public.organizations o on o.id = m.org_id
   where o.kind = 'personal' and m.user_id = 'a0000000-0000-4000-8000-000000000001'),
  'owner', 'inscription : owner de son espace personnel');
select is((select full_name from public.profiles where id = 'b0000000-0000-4000-8000-000000000002'), 'bob',
  'inscription : nom par défaut = partie locale de l''e-mail');

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok($$ select count(*) from public.organizations $$, '42501', null,
  'anon : aucun accès aux tables');
reset role;

-- ---------------------------------------------------------------- Alice crée le labo
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "email": "alice@example.org", "role": "authenticated"}';

select lives_ok($$ select public.create_team_organization('Labo Kinshasa', 'labo-kin') $$,
  'alice crée une organisation d''équipe');
select is(
  (select m.role::text from public.organization_members m join public.organizations o on o.id = m.org_id
   where o.slug = 'labo-kin'),
  'owner', 'alice est owner du labo');
select throws_ok(
  $$ select public.invite_member(
       (select id from public.organizations where kind = 'personal'), 'bob@example.org', 'researcher') $$,
  '22023', null, 'pas d''invitation dans un espace personnel');
select throws_ok(
  $$ select public.invite_member((select id from public.organizations where slug = 'labo-kin'), 'bob@example.org', 'owner') $$,
  '22023', null, 'pas d''invitation directe avec le rôle owner');
select lives_ok(
  $$ select public.invite_member((select id from public.organizations where slug = 'labo-kin'), '  Bob@Example.org ', 'researcher') $$,
  'alice invite bob (e-mail normalisé)');
select lives_ok(
  $$ select public.invite_member((select id from public.organizations where slug = 'labo-kin'), 'carol@example.org', 'viewer') $$,
  'alice invite carol');
select lives_ok(
  $$ insert into public.research_projects (org_id, name)
     values ((select id from public.organizations where slug = 'labo-kin'), 'Étude MAS') $$,
  'alice crée un projet');
select lives_ok(
  $$ insert into public.research_projects (org_id, name, restricted)
     values ((select id from public.organizations where slug = 'labo-kin'), 'Essai confidentiel', true) $$,
  'alice crée un projet restreint');
reset role;

-- Identifiants partagés entre les rôles simulés.
select set_config('t.lab', (select id::text from public.organizations where slug = 'labo-kin'), true);
select set_config('t.carol_inv', (select id::text from public.organization_invitations where email = 'carol@example.org'), true);
select set_config('t.secret', (select id::text from public.research_projects where name = 'Essai confidentiel'), true);

-- ---------------------------------------------------------------- Bob (invité researcher)
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "email": "bob@example.org", "role": "authenticated"}';

select is((select count(*)::int from public.organization_invitations), 1, 'bob voit seulement sa propre invitation');
select is((select count(*)::int from public.organizations where slug = 'labo-kin'), 0,
  'bob ne voit pas le labo avant d''accepter');
select throws_ok($$ select public.accept_invitation(current_setting('t.carol_inv')::uuid) $$, 'P0002', null,
  'bob ne peut pas accepter l''invitation de carol');
select lives_ok($$ select public.accept_invitation((select id from public.organization_invitations)) $$,
  'bob accepte son invitation');
select is((select count(*)::int from public.organizations), 2, 'bob voit son espace et le labo');
select is((select count(*)::int from public.research_projects), 1, 'bob ne voit pas le projet restreint');
select lives_ok(
  $$ insert into public.research_projects (org_id, name) values (current_setting('t.lab')::uuid, 'Projet de Bob') $$,
  'researcher : peut créer un projet');
select throws_ok(
  $$ insert into public.research_projects (org_id, name, created_by)
     values (current_setting('t.lab')::uuid, 'Usurpation', 'a0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'created_by doit être l''appelant');
select throws_ok($$ select public.invite_member(current_setting('t.lab')::uuid, 'eve@example.org', 'viewer') $$,
  '42501', null, 'researcher : ne peut pas inviter');
select throws_ok($$ update public.organizations set plan = 'team' $$, '42501', null,
  'personne ne peut changer son plan');
select throws_ok(
  $$ insert into public.organization_members (org_id, user_id, role)
     values (current_setting('t.lab')::uuid, 'b0000000-0000-4000-8000-000000000002', 'owner') $$,
  '42501', null, 'pas d''auto-promotion par écriture directe');
select is((select count(*)::int from public.audit_logs where org_id = current_setting('t.lab')::uuid), 0,
  'researcher : pas d''accès au journal d''audit du labo');
reset role;

-- ---------------------------------------------------------------- Carol (viewer)
set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "email": "carol@example.org", "role": "authenticated"}';
select lives_ok($$ select public.accept_invitation(current_setting('t.carol_inv')::uuid) $$, 'carol accepte');
select is((select count(*)::int from public.research_projects), 2, 'viewer : voit les projets non restreints');
select throws_ok(
  $$ insert into public.research_projects (org_id, name) values (current_setting('t.lab')::uuid, 'Interdit') $$,
  '42501', null, 'viewer : ne peut pas créer de projet');
select is((select count(*)::int from public.profiles), 3, 'carol voit les profils des membres du labo (et le sien)');
reset role;

-- ---------------------------------------------------------------- Dave (extérieur)
set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "email": "dave@example.org", "role": "authenticated"}';
select is((select count(*)::int from public.organizations), 1, 'extérieur : ne voit que son espace');
select is((select count(*)::int from public.research_projects), 0, 'extérieur : aucun projet du labo');
select is((select count(*)::int from public.organization_members where org_id = current_setting('t.lab')::uuid), 0,
  'extérieur : aucun membre du labo');
select is((select count(*)::int from public.profiles), 1, 'extérieur : ne voit que son propre profil');
select throws_ok(
  $$ insert into public.research_projects (org_id, name) values (current_setting('t.lab')::uuid, 'Intrusion') $$,
  '42501', null, 'extérieur : ne peut pas écrire dans le labo');
reset role;

-- ---------------------------------------------------------------- projets restreints
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "email": "alice@example.org", "role": "authenticated"}';
select lives_ok(
  $$ insert into public.project_members (org_id, project_id, user_id)
     values (current_setting('t.lab')::uuid, current_setting('t.secret')::uuid, 'b0000000-0000-4000-8000-000000000002') $$,
  'admin : donne accès au projet restreint à bob');
select throws_ok(
  $$ insert into public.project_members (org_id, project_id, user_id)
     values (current_setting('t.lab')::uuid, current_setting('t.secret')::uuid, 'd0000000-0000-4000-8000-000000000004') $$,
  '23503', null, 'impossible d''ajouter un non-membre de l''organisation à un projet');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "email": "bob@example.org", "role": "authenticated"}';
select is((select count(*)::int from public.research_projects where id = current_setting('t.secret')::uuid), 1,
  'bob voit le projet restreint une fois ajouté');
select throws_ok(
  $$ update public.research_projects set restricted = false where id = current_setting('t.secret')::uuid $$,
  '42501', null, 'researcher : ne peut pas lever la restriction');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "email": "carol@example.org", "role": "authenticated"}';
select is((select count(*)::int from public.research_projects where id = current_setting('t.secret')::uuid), 0,
  'carol ne voit toujours pas le projet restreint');
reset role;

-- ---------------------------------------------------------------- rôles et propriétaires
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "email": "alice@example.org", "role": "authenticated"}';
select throws_ok(
  $$ select public.change_member_role(current_setting('t.lab')::uuid, 'a0000000-0000-4000-8000-000000000001', 'admin') $$,
  '22023', null, 'le dernier owner ne peut pas se rétrograder');
select throws_ok(
  $$ select public.remove_member(current_setting('t.lab')::uuid, 'a0000000-0000-4000-8000-000000000001') $$,
  '22023', null, 'le dernier owner ne peut pas partir');
select lives_ok(
  $$ select public.change_member_role(current_setting('t.lab')::uuid, 'b0000000-0000-4000-8000-000000000002', 'admin') $$,
  'owner : promeut bob admin');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "email": "bob@example.org", "role": "authenticated"}';
select throws_ok(
  $$ select public.change_member_role(current_setting('t.lab')::uuid, 'c0000000-0000-4000-8000-000000000003', 'admin') $$,
  '42501', null, 'admin : ne peut pas nommer un autre admin');
select lives_ok(
  $$ select public.change_member_role(current_setting('t.lab')::uuid, 'c0000000-0000-4000-8000-000000000003', 'analyst') $$,
  'admin : peut changer un viewer en analyst');
select throws_ok(
  $$ select public.remove_member(current_setting('t.lab')::uuid, 'a0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'admin : ne peut pas retirer un owner');
select throws_ok($$ select public.set_ai_policy(current_setting('t.lab')::uuid, 'full') $$, '42501', null,
  'admin : ne peut pas changer la politique IA');
select ok((select count(*) from public.audit_logs where org_id = current_setting('t.lab')::uuid) > 0,
  'admin : lit le journal d''audit');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "email": "carol@example.org", "role": "authenticated"}';
select lives_ok($$ select public.remove_member(current_setting('t.lab')::uuid, 'c0000000-0000-4000-8000-000000000003') $$,
  'un membre peut quitter l''organisation');
select is((select count(*)::int from public.research_projects), 0, 'après départ : plus aucun projet du labo visible');
select throws_ok(
  $$ select public.remove_member((select id from public.organizations where kind = 'personal'), 'c0000000-0000-4000-8000-000000000003') $$,
  '22023', null, 'impossible de quitter son espace personnel');
reset role;

-- ---------------------------------------------------------------- audit
select results_eq(
  $$ select action from public.audit_logs where org_id = current_setting('t.lab')::uuid order by id $$,
  $$ values ('organization.created'), ('member.invited'), ('member.invited'), ('member.joined'),
            ('member.joined'), ('member.role_changed'), ('member.role_changed'), ('member.removed') $$,
  'journal d''audit complet et ordonné');
select throws_ok($$ update public.audit_logs set action = 'x.y' $$, '42501', null, 'audit : modification impossible');
select throws_ok($$ delete from public.audit_logs $$, '42501', null, 'audit : suppression impossible');

select * from finish();
rollback;
