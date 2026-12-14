-- Buckets par usage : exports, collect-media, org-assets (migration 20261215110000).
-- Acteurs : Alice (owner), Bob (researcher), Erin (analyst), Carol (viewer), Dave (extérieur),
-- deux téléphones de collecte (sessions anonymes) : l'un attribué à l'enquête, l'autre non.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true);

insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-buckets');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Enquête', 'a0000000-0000-4000-8000-000000000001');
insert into public.surveys (id, org_id, project_id, title, status) values
  ('50000000-0000-4000-8000-000000000050', '10000000-0000-4000-8000-000000000010',
   '20000000-0000-4000-8000-000000000020', 'Ouverte', 'open'),
  ('60000000-0000-4000-8000-000000000060', '10000000-0000-4000-8000-000000000010',
   '20000000-0000-4000-8000-000000000020', 'Brouillon', 'draft');
insert into public.field_agents (id, org_id, project_id, display_name) values
  ('70000000-0000-4000-8000-000000000071', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Agent 1'),
  ('70000000-0000-4000-8000-000000000072', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Agent 2');
insert into public.field_agent_sessions (user_id, agent_id) values
  ('f1000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000071'),
  ('f2000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000072');
insert into public.survey_assignments (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '50000000-0000-4000-8000-000000000050', '70000000-0000-4000-8000-000000000071'),
  ('10000000-0000-4000-8000-000000000010', '60000000-0000-4000-8000-000000000060', '70000000-0000-4000-8000-000000000071');

-- ---------------------------------------------------------------- buckets
select is((select count(*)::int from storage.buckets where id in ('exports', 'collect-media', 'org-assets') and not public),
  3, 'trois buckets privés');
select is((select file_size_limit from storage.buckets where id = 'collect-media'), 20971520::bigint, 'collect-media : 20 Mio');
select ok(not exists (select 1 from storage.buckets where id = 'org-assets' and 'image/svg+xml' = any(allowed_mime_types)),
  'org-assets : pas de SVG');
select is(public.storage_survey_id('org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/50000000-0000-4000-8000-000000000050/90000000-0000-4000-8000-000000000090/p.jpg'),
  '50000000-0000-4000-8000-000000000050'::uuid, 'chemin média : enquête extraite');
select is(public.storage_survey_id('org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/50000000-0000-4000-8000-000000000050/p.jpg'),
  null, 'chemin média sans identifiant de fiche → null');

-- ---------------------------------------------------------------- exports
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('exports',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/exports/propre.csv') $$,
  'analyst : dépose un export');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('exports',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/autre/propre.csv') $$,
  '42501', null, 'export hors du dossier exports/ refusé');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('exports',
  'org/10000000-0000-4000-8000-000000000010/libre.csv') $$,
  '42501', null, 'export hors projet refusé');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('exports',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/exports/v.csv') $$,
  '42501', null, 'viewer : ne dépose pas d''export');
select is((select count(*)::int from storage.objects where bucket_id = 'exports'), 1, 'viewer : lit les exports');

set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'exports'), 0, 'extérieur : aucun export');

-- ---------------------------------------------------------------- collect-media
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('collect-media',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/50000000-0000-4000-8000-000000000050/90000000-0000-4000-8000-000000000091/photo.jpg') $$,
  'téléphone attribué : dépose une photo');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('collect-media',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/60000000-0000-4000-8000-000000000060/90000000-0000-4000-8000-000000000092/photo.jpg') $$,
  '42501', null, 'enquête en brouillon : dépôt refusé');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('collect-media',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000021/surveys/50000000-0000-4000-8000-000000000050/90000000-0000-4000-8000-000000000093/photo.jpg') $$,
  '42501', null, 'projet du chemin différent de celui de l''enquête : refusé');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('collect-media',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/50000000-0000-4000-8000-000000000050/90000000-0000-4000-8000-000000000094/a/b.jpg') $$,
  '42501', null, 'sous-dossier en trop : refusé');
select is((select count(*)::int from storage.objects where bucket_id = 'collect-media'), 0,
  'téléphone : ne relit pas les pièces jointes');

set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('collect-media',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/50000000-0000-4000-8000-000000000050/90000000-0000-4000-8000-000000000095/photo.jpg') $$,
  '42501', null, 'téléphone non attribué : refusé');

set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('collect-media',
  'org/10000000-0000-4000-8000-000000000010/projects/20000000-0000-4000-8000-000000000020/surveys/50000000-0000-4000-8000-000000000050/90000000-0000-4000-8000-000000000096/scan.pdf') $$,
  'researcher : saisie au bureau');

set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'collect-media'), 2, 'analyst : lit les pièces jointes');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'collect-media'), 0, 'viewer : pas les pièces jointes (comme les fiches)');

-- ---------------------------------------------------------------- org-assets
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('org-assets',
  'org/10000000-0000-4000-8000-000000000010/branding/logo.png') $$, 'owner : dépose le logo');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('org-assets',
  'org/10000000-0000-4000-8000-000000000010/branding/x/logo.png') $$, '42501', null, 'logo : sous-dossier refusé');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('org-assets',
  'org/10000000-0000-4000-8000-000000000010/branding/autre.png') $$, '42501', null, 'researcher : ne change pas le logo');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'org-assets'), 1, 'viewer : voit le logo');
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'org-assets'), 0, 'extérieur : pas le logo');

select * from finish();
rollback;
