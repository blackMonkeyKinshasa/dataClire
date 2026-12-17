-- Commentaires et réponses des publications (migrations 20261217090000, 20261217100000 et 20261217110000, ADR 0013).
-- Acteurs : Alice (owner), Bob (researcher, auteur), Carol (viewer), Dave (extérieur), Eve (extérieur), visiteur.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false, '{"full_name": "Alice Kabila"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false, '{"full_name": "Bob Mukendi"}'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false, '{"full_name": "Carol Ilunga"}'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false, '{"full_name": "Dave Tshala"}'),
  ('e0000000-0000-4000-8000-000000000005', 'eve@example.org', false, '{}');

insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo Nutrition', 'labo-comments');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer');

insert into public.publications (id, org_id, title, visibility, access, created_by, status, published_at, completeness, storage_path) values
  ('90000000-0000-4000-8000-000000000091', '10000000-0000-4000-8000-000000000010', 'Rapport public', 'public', 'read_download',
   'b0000000-0000-4000-8000-000000000002', 'published', now(), 95,
   'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000091/report.pdf'),
  ('90000000-0000-4000-8000-000000000092', '10000000-0000-4000-8000-000000000010', 'Rapport interne', 'internal', 'read_download',
   'b0000000-0000-4000-8000-000000000002', 'published', now(), 70,
   'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000092/report.pdf'),
  ('90000000-0000-4000-8000-000000000093', '10000000-0000-4000-8000-000000000010', 'Brouillon', 'internal', 'read_download',
   'b0000000-0000-4000-8000-000000000002', 'draft', null, null, null);

-- ---------------------------------------------------------------- écrire
set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select lives_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000091', '  Très clair, merci.  ') $$,
  'extérieur connecté : commente une publication publique');
select is((select author_name || '|' || body from public.publication_comments where body = 'Très clair, merci.'),
  'Dave Tshala|Très clair, merci.', 'nom recopié du profil, texte nettoyé');
select throws_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000092', 'Je ne devrais pas') $$,
  '42501', null, 'extérieur : ne commente pas une publication interne');
select throws_ok($$ insert into public.publication_comments (publication_id, author_id, body) values
  ('90000000-0000-4000-8000-000000000091', 'c0000000-0000-4000-8000-000000000003', 'Usurpation') $$,
  '42501', null, 'ne choisit pas l''auteur');
select throws_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000091', '   ') $$,
  '23514', null, 'commentaire vide refusé');
select throws_ok($$ update public.publication_comments set body = 'Modifié' $$,
  '42501', null, 'pas de modification');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000092', 'Tableau 3 à revoir') $$,
  'viewer de l''équipe : commente une publication interne');
select throws_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000093', 'Brouillon') $$,
  '42501', null, 'brouillon : pas de commentaire');

set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select lives_ok($$ insert into public.publication_comments (publication_id, body)
  select '90000000-0000-4000-8000-000000000091', 'Message ' || g from generate_series(1, 20) g $$,
  '20 commentaires en 10 minutes : acceptés');
select throws_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000091', 'Un de trop') $$,
  '22023', null, 'débit limité : le 21e est refusé');
select is((select author_name from public.publication_comments where author_id = 'e0000000-0000-4000-8000-000000000005' limit 1),
  'eve', 'sans nom : partie locale de l''adresse (profil)');

-- Session anonyme (enquêteur de terrain) : ni écriture ni lecture.
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated", "is_anonymous": true}';
select throws_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000091', 'Depuis le téléphone') $$,
  '42501', null, 'session anonyme : ne commente pas');
select is((select count(*)::int from public.publication_comments), 0, 'session anonyme : ne lit pas les commentaires');

-- ---------------------------------------------------------------- lire
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select throws_ok($$ select count(*) from public.publication_comments $$,
  '42501', null, 'visiteur sans compte : ne lit pas les commentaires');

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.publication_comments), 21,
  'extérieur : seulement les commentaires des publications publiques');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.publication_comments), 22, 'viewer : publiques et internes');

-- ---------------------------------------------------------------- supprimer
select lives_ok($$ delete from public.publication_comments where body = 'Très clair, merci.' $$, 'viewer : delete lancé');
select is((select count(*)::int from public.publication_comments where body = 'Très clair, merci.'), 1,
  'viewer : ne supprime pas le commentaire d''un autre');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ delete from public.publication_comments where author_id = 'e0000000-0000-4000-8000-000000000005' $$,
  'auteur de la publication : modère');
select is((select count(*)::int from public.publication_comments), 2, 'auteur : 20 commentaires retirés');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$ delete from public.publication_comments where body = 'Tableau 3 à revoir' $$, 'viewer : supprime le sien');
select is((select count(*)::int from public.publication_comments), 1, 'le sien est supprimé');

-- ---------------------------------------------------------------- réponses (droit de réponse)
-- Fil : commentaire de Dave sur la publication de Bob.
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ insert into public.publication_comments (publication_id, parent_id, body)
  select publication_id, id, 'Merci, l''unité est le kilogramme.' from public.publication_comments where body = 'Très clair, merci.' $$,
  'auteur de la publication : répond');
select is((select from_publisher from public.publication_comments where body = 'Merci, l''unité est le kilogramme.'), true,
  'réponse de l''auteur marquée « Auteur » par la base');

set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select lives_ok($$ insert into public.publication_comments (publication_id, parent_id, body)
  select publication_id, id, 'Parfait, merci.' from public.publication_comments where body = 'Très clair, merci.' $$,
  'auteur du commentaire : poursuit la conversation');
select is((select from_publisher from public.publication_comments where body = 'Parfait, merci.'), false, 'pas « Auteur »');
select throws_ok($$ insert into public.publication_comments (publication_id, parent_id, body)
  select publication_id, id, 'Réponse à une réponse' from public.publication_comments where body = 'Parfait, merci.' $$,
  '22023', null, 'un seul niveau : pas de réponse à une réponse');
select is((select count(*)::int from public.publication_comments where parent_id is not null), 2,
  'participant : voit les réponses');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok($$ insert into public.publication_comments (publication_id, parent_id, body)
  select publication_id, id, 'Je m''invite' from public.publication_comments where body = 'Très clair, merci.' $$,
  '42501', null, 'un tiers ne répond pas dans le fil d''un autre');
select lives_ok($$ insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000092', 'Question sur l''interne') $$, 'viewer : nouveau commentaire sur l''interne');

set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok($$ insert into public.publication_comments (publication_id, parent_id, body)
  select publication_id, id, 'Réponse de l''équipe.' from public.publication_comments where body = 'Très clair, merci.' $$,
  'admin de l''organisation : peut répondre');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ insert into public.publication_comments (publication_id, parent_id, body)
  select '90000000-0000-4000-8000-000000000091', id, 'Mauvaise publication' from public.publication_comments where body = 'Question sur l''interne' $$,
  '22023', null, 'réponse rattachée à une autre publication : refusée');

set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select lives_ok($$ delete from public.publication_comments where body = 'Très clair, merci.' $$, 'auteur : supprime son commentaire');
select is((select count(*)::int from public.publication_comments where publication_id = '90000000-0000-4000-8000-000000000091'), 0,
  'commentaire supprimé : ses réponses aussi');

-- Publication retirée : commentaires invisibles.
reset role;
update public.publications set status = 'withdrawn', withdrawn_at = now() where id = '90000000-0000-4000-8000-000000000091';
set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.publication_comments), 0, 'retirée : commentaires masqués');

select * from finish();
rollback;
