-- Politiques du bucket « datasets » (docs/DATABASE.md §6).
-- Acteurs : Alice (owner), Bob (researcher), Carol (viewer), Dave (extérieur).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org');

-- Mise en place directe (rôle propriétaire) : le labo, ses membres, deux projets.
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer');
insert into public.research_projects (id, org_id, name, restricted, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Ouvert', false,
   'a0000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000010', 'Restreint', true,
   'a0000000-0000-4000-8000-000000000001');

select is(public.storage_org_id('org/10000000-0000-4000-8000-000000000010/x.csv'),
  '10000000-0000-4000-8000-000000000010'::uuid, 'chemin : organisation extraite');
select is(public.storage_org_id('org/pas-un-uuid/x.csv'), null, 'chemin : uuid invalide → null');
select is(public.storage_org_id('autre/10000000-0000-4000-8000-000000000010/x.csv'), null,
  'chemin : préfixe autre que org/ → null');

-- ---------------------------------------------------------------- dépôt
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('datasets',
     'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/datasets/d1/raw/a.csv') $$,
  'researcher : dépose dans un projet ouvert');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('datasets',
     'org/10000000-0000-4000-8000-000000000010/projects/30000000-0000-4000-8000-000000000030/datasets/d2/raw/b.csv') $$,
  '42501', null, 'researcher : pas de dépôt dans un projet restreint sans accès');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('datasets', 'public/fichier.csv') $$,
  '42501', null, 'dépôt hors arborescence org/ refusé');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('datasets',
     'org/10000000-0000-4000-8000-000000000010/projects/30000000-0000-4000-8000-000000000030/datasets/d2/raw/b.csv') $$,
  'owner : dépose dans le projet restreint');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('datasets',
     'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/datasets/d3/raw/c.csv') $$,
  '42501', null, 'viewer : ne peut pas déposer');

-- ---------------------------------------------------------------- lecture
select is((select count(*)::int from storage.objects where bucket_id = 'datasets'), 1,
  'viewer : lit le projet ouvert, pas le restreint');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'datasets'), 0,
  'extérieur : aucun fichier visible');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('datasets',
     'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/datasets/d4/raw/d.csv') $$,
  '42501', null, 'extérieur : ne peut pas déposer');
reset role;

-- ---------------------------------------------------------------- suppression
-- Les versions récentes de Storage refusent les DELETE SQL directs sans ce réglage ;
-- on teste ici les politiques RLS, pas l'API Storage.
set local storage.allow_delete_query to 'true';
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
delete from storage.objects where bucket_id = 'datasets';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'datasets'), 2,
  'researcher : ne supprime rien (suppression réservée aux admins)');

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
delete from storage.objects where bucket_id = 'datasets';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'datasets'), 0,
  'owner : supprime');

select * from finish();
rollback;
