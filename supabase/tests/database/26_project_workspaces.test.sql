-- Travail des projets cloud (migration 20270101090000, ADR 0028).
-- Acteurs : Bob (owner), Rita (researcher), Erin (analyst), Olga (hors organisation).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('c0000000-0000-4000-8000-000000000003', 'rita@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('d0000000-0000-4000-8000-000000000004', 'olga@example.org', false);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-espaces');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Autre', 'b0000000-0000-4000-8000-000000000002');

select has_table('public', 'project_workspaces', 'table présente');
select policies_are('public', 'project_workspaces',
  array['project_workspaces_select', 'project_workspaces_insert', 'project_workspaces_update', 'project_workspaces_delete']);

set local role authenticated;

-- ------------------------------------------------------------------ Rita (chercheuse)
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$
  insert into public.project_workspaces (project_id, org_id, state, raw_path, raw_sha256, row_count, revision, saved_by)
  values ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', '{"codebook": []}',
          'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/datasets/x/raw/' || repeat('a', 64) || '.csv',
          repeat('a', 64), 12, 40, 'b0000000-0000-4000-8000-000000000002')
$$, 'la chercheuse enregistre le travail');
select is((select revision from public.project_workspaces where project_id = '20000000-0000-4000-8000-000000000020'), 1,
  'révision posée par la base (1), pas par le client');
select is((select saved_by from public.project_workspaces where project_id = '20000000-0000-4000-8000-000000000020'),
  'c0000000-0000-4000-8000-000000000003'::uuid, 'auteur = appelant');

select throws_ok($$
  insert into public.project_workspaces (project_id, org_id, state, raw_path, raw_sha256)
  values ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', '{}',
          'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/raw/x.csv', repeat('b', 64))
$$, '23514', null, 'le CSV doit être dans le dossier du projet');
select throws_ok($$
  insert into public.project_workspaces (project_id, org_id, state) values
  ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', '[]')
$$, '23514', null, 'état = objet JSON');

-- Écriture conditionnelle : seule la révision lue est remplacée.
with u as (update public.project_workspaces set state = '{"codebook": [1]}'
          where project_id = '20000000-0000-4000-8000-000000000020' and revision = 1 returning revision)
select is((select revision from u), 2, 'mise à jour : révision 2');
with u as (update public.project_workspaces set state = '{"codebook": [2]}'
          where project_id = '20000000-0000-4000-8000-000000000020' and revision = 1 returning revision)
select is((select count(*)::int from u), 0, 'révision périmée : rien n''est écrasé');
select throws_ok($$
  update public.project_workspaces set project_id = '20000000-0000-4000-8000-000000000021'
  where project_id = '20000000-0000-4000-8000-000000000020'
$$, '22023', null, 'projet immuable');
with d as (delete from public.project_workspaces where project_id = '20000000-0000-4000-8000-000000000020' returning 1)
select is((select count(*)::int from d), 0, 'la chercheuse ne supprime pas');

-- ------------------------------------------------------------------ Erin (analyste)
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select state from public.project_workspaces where project_id = '20000000-0000-4000-8000-000000000020'),
  '{"codebook": [1]}'::jsonb, 'l''analyste lit le travail');
with u as (update public.project_workspaces set state = '{}'
          where project_id = '20000000-0000-4000-8000-000000000020' returning 1)
select is((select count(*)::int from u), 0, 'l''analyste ne modifie pas');
select throws_ok($$
  insert into public.project_workspaces (project_id, org_id, state) values
  ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', '{}')
$$, '42501', null, 'l''analyste ne crée pas');

-- ------------------------------------------------------------------ Olga (extérieure)
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.project_workspaces), 0, 'hors organisation : rien de visible');
select throws_ok($$
  insert into public.project_workspaces (project_id, org_id, state) values
  ('20000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', '{}')
$$, '42501', null, 'hors organisation : aucune écriture');

-- ------------------------------------------------------------------ Bob (propriétaire)
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
with d as (delete from public.project_workspaces where project_id = '20000000-0000-4000-8000-000000000020' returning 1)
select is((select count(*)::int from d), 1, 'le propriétaire supprime');

reset role;
set local role anon;
select throws_ok($$ select 1 from public.project_workspaces $$, '42501', null, 'anon : aucun accès');
reset role;
select ok(not has_function_privilege('authenticated', 'public.project_workspaces_stamp()', 'execute'), 'fonction du déclencheur non exposée');

select * from finish();
rollback;
