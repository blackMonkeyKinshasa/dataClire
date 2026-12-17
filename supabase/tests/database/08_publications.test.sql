-- Publications (migrations 20261216090000 et 20261217090000, ADR 0013).
-- Acteurs : Alice (owner), Bob (researcher), Carol (viewer), Dave (extérieur), visiteur sans compte.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false, '{"full_name": "Alice Kabila"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false, '{"full_name": "Bob Mukendi"}'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false, '{}'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false, '{}');

insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo Nutrition', 'labo-publications');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer');

-- ---------------------------------------------------------------- création (Bob)
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select lives_ok($$ insert into public.publications (id, org_id, title, visibility, access, created_by) values
  ('90000000-0000-4000-8000-000000000091', '10000000-0000-4000-8000-000000000010', 'Enquête publique', 'public', 'read', 'b0000000-0000-4000-8000-000000000002'),
  ('90000000-0000-4000-8000-000000000092', '10000000-0000-4000-8000-000000000010', 'Enquête interne', 'internal', 'read_download', 'b0000000-0000-4000-8000-000000000002'),
  ('90000000-0000-4000-8000-000000000093', '10000000-0000-4000-8000-000000000010', 'Trop incomplète', 'public', 'read', 'b0000000-0000-4000-8000-000000000002') $$,
  'researcher : crée des brouillons');
select is((select publisher from public.publications where id = '90000000-0000-4000-8000-000000000091'),
  'Labo Nutrition', 'éditeur : nom de l''organisation, recopié par la base');
select throws_ok($$ insert into public.publications (org_id, title, visibility, status, created_by) values
  ('10000000-0000-4000-8000-000000000010', 'Déjà publiée', 'internal', 'published', 'b0000000-0000-4000-8000-000000000002') $$,
  '42501', null, 'client : ne crée pas une publication déjà publiée');
select throws_ok($$ update public.publications set status = 'published' where id = '90000000-0000-4000-8000-000000000092' $$,
  '42501', null, 'client : ne publie pas lui-même (colonne status non modifiable)');
select throws_ok($$ update public.publications set completeness = 100 where id = '90000000-0000-4000-8000-000000000092' $$,
  '42501', null, 'client : ne fixe pas la complétude');
select lives_ok($$ update public.publications set summary = 'Résumé' where id = '90000000-0000-4000-8000-000000000092' $$,
  'auteur : modifie son brouillon');

-- Dépôt du fichier : chemin exact du brouillon de l'auteur seulement.
select lives_ok($$ insert into storage.objects (bucket_id, name, owner) values ('publications',
  'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000091/report.pdf',
  'b0000000-0000-4000-8000-000000000002') $$, 'auteur : dépose le fichier de son brouillon');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('publications',
  'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000091/autre.pdf') $$,
  '42501', null, 'autre nom de fichier refusé');
select is((select count(*)::int from storage.objects where bucket_id = 'publications'), 1,
  'auteur : voit seulement le fichier de son brouillon');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok($$ insert into public.publications (org_id, title, visibility, created_by) values
  ('10000000-0000-4000-8000-000000000010', 'Par un viewer', 'internal', 'c0000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'viewer : ne publie pas');
select is((select count(*)::int from public.publications), 0, 'viewer : ne voit pas les brouillons des autres');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('publications',
  'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000092/report.pdf') $$,
  '42501', null, 'viewer : ne dépose pas le fichier d''un autre');
select is((select count(*)::int from storage.objects where bucket_id = 'publications'), 0,
  'viewer : aucune lecture directe du fichier');

-- ---------------------------------------------------------------- publication (serveur)
reset role;
select lives_ok($$ update public.publications set status = 'published', published_at = now(), completeness = 96.5,
  row_count = 120, column_count = 8, storage_path = 'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000091/report.pdf'
  where id = '90000000-0000-4000-8000-000000000091' $$, 'serveur : publie au public à 96,5 %');
select lives_ok($$ update public.publications set status = 'published', published_at = now(), completeness = 70,
  row_count = 50, column_count = 4, storage_path = 'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000092/report.pdf'
  where id = '90000000-0000-4000-8000-000000000092' $$, 'serveur : publie en interne à 70 % (pas de seuil)');
select throws_ok($$ update public.publications set status = 'published', published_at = now(), completeness = 89.99,
  storage_path = 'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000093/report.pdf'
  where id = '90000000-0000-4000-8000-000000000093' $$,
  '23514', null, 'public sous 90 % : refusé par la base, même pour le serveur');
select throws_ok($$ update public.publications set status = 'published', published_at = now(), completeness = 95,
  storage_path = 'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000093/data.csv'
  where id = '90000000-0000-4000-8000-000000000093' $$,
  '23514', null, 'tableau CSV : refusé, une publication est un rapport PDF');
select is((select allowed_mime_types from storage.buckets where id = 'publications'), array['application/pdf'],
  'bucket : PDF seulement');
select throws_ok($$ update public.publications set visibility = 'public' where id = '90000000-0000-4000-8000-000000000092' $$,
  '23514', null, 'interne à 70 % : ne devient pas publique');
select throws_ok($$ update public.publications set title = 'Autre titre' where id = '90000000-0000-4000-8000-000000000091' $$,
  '42501', null, 'publiée : contenu figé');

-- ---------------------------------------------------------------- lecture
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select is((select array_agg(title order by title) from public.publications), array['Enquête publique'],
  'visiteur sans compte : seulement les publications publiques');
select ok(public.can_read_publication('90000000-0000-4000-8000-000000000091'), 'visiteur : peut lire la publique');
select ok(not public.can_read_publication('90000000-0000-4000-8000-000000000092'), 'visiteur : pas l''interne');

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select array_agg(title order by title) from public.publications), array['Enquête publique'],
  'extérieur connecté : seulement les publiques');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select array_agg(title order by title) from public.publications), array['Enquête interne', 'Enquête publique'],
  'viewer de l''équipe : publiques et internes publiées, pas les brouillons');
select ok(public.can_read_publication('90000000-0000-4000-8000-000000000092'), 'viewer : peut lire l''interne');

-- ---------------------------------------------------------------- retrait
select throws_ok($$ select public.withdraw_publication('90000000-0000-4000-8000-000000000091') $$,
  'P0002', null, 'viewer : ne retire pas la publication d''un autre');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ select public.withdraw_publication('90000000-0000-4000-8000-000000000091') $$, 'auteur : retire sa publication');
select is((select count(*)::int from storage.objects where bucket_id = 'publications'), 0,
  'auteur : plus de lecture directe une fois publié');
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select is((select count(*)::int from public.publications), 0, 'retirée : plus visible du public');

reset role;
select throws_ok($$ update public.publications set status = 'published' where id = '90000000-0000-4000-8000-000000000091' $$,
  '22023', null, 'retrait définitif');
select is((select count(*)::int from public.audit_logs where action = 'publication.withdrawn'), 1, 'retrait journalisé');

select * from finish();
rollback;
