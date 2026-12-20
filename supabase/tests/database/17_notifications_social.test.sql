-- Notifications, j'aime, enregistrements (migration 20261223090000, ADR 0018).
-- Acteurs : Alice (owner), Bob (researcher, auteur), Carol (viewer), Dave (extérieur), visiteur.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false, '{"full_name": "Alice Kabila"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false, '{"full_name": "Bob Mukendi"}'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false, '{"full_name": "Carol Ilunga"}'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false, '{"full_name": "Dave Tshala"}');

insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo Nutrition', 'labo-notif');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher');

select is((select count(*)::int from public.notifications), 0, 'membres fondateurs : aucune annonce');

insert into public.organization_members (org_id, user_id, role, invited_by) values
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer', 'a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.notifications where kind = 'org.member_joined'), 1,
  'arrivée d''un membre invité : annoncée aux admins seulement (Alice)');
select is((select data->>'actor' from public.notifications where kind = 'org.member_joined' and user_id = 'a0000000-0000-4000-8000-000000000001'),
  'Carol Ilunga', 'nom de la personne arrivée');

insert into public.publications (id, org_id, title, visibility, access, created_by, status) values
  ('90000000-0000-4000-8000-000000000091', '10000000-0000-4000-8000-000000000010', 'Rapport public', 'public', 'read_download',
   'b0000000-0000-4000-8000-000000000002', 'draft'),
  ('90000000-0000-4000-8000-000000000092', '10000000-0000-4000-8000-000000000010', 'Rapport interne', 'internal', 'read_download',
   'b0000000-0000-4000-8000-000000000002', 'draft');
update public.publications set status = 'published', published_at = now(), completeness = 95,
  storage_path = 'org/10000000-0000-4000-8000-000000000010/publications/' || id::text || '/report.pdf';

select is((select count(*)::int from public.notifications where kind = 'publication.new'), 4,
  'nouvelle publication : chaque membre sauf l''auteur, une par publication (2 × 2)');
select is((select count(*)::int from public.notifications where kind = 'publication.new' and user_id = 'b0000000-0000-4000-8000-000000000002'), 0,
  'l''auteur n''est pas notifié de sa propre publication');

-- ---------------------------------------------------------------- j'aime
set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select liked from public.toggle_publication_like('90000000-0000-4000-8000-000000000091')), true, 'extérieur : aime une publication publique');
select throws_ok($$ select public.toggle_publication_like('90000000-0000-4000-8000-000000000092') $$,
  'P0002', null, 'extérieur : pas de j''aime sur une publication interne');
select throws_ok($$ insert into public.publication_likes (publication_id, user_id) values
  ('90000000-0000-4000-8000-000000000091', 'd0000000-0000-4000-8000-000000000004') $$,
  '42501', null, 'pas d''écriture directe');
select is((select saved from public.publication_social(array['90000000-0000-4000-8000-000000000091'::uuid])), false, 'pas encore enregistrée');
select is(public.toggle_publication_save('90000000-0000-4000-8000-000000000091'), true, 'enregistre');
select is((select count(*)::int from public.my_saved_publications()), 1, 'liste de mes enregistrements');

set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select likes from public.toggle_publication_like('90000000-0000-4000-8000-000000000091')), 2, 'deuxième j''aime : total 2');
select is((select liked from public.toggle_publication_like('90000000-0000-4000-8000-000000000092')), true, 'membre : aime une publication interne');
select is((select count(*)::int from public.publication_likes), 2, 'chacun ne voit que ses propres j''aime');
select is((select string_agg(kind, ',') from public.notifications), 'publication.new,publication.new', 'Carol ne voit que ses propres notifications');

-- Visiteur : compteurs des publications publiques seulement.
reset role;
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select is((select likes || '|' || liked from public.publication_social(array[
  '90000000-0000-4000-8000-000000000091'::uuid, '90000000-0000-4000-8000-000000000092'::uuid])), '2|false',
  'visiteur : compteur public, rien sur l''interne');
select throws_ok($$ select public.toggle_publication_like('90000000-0000-4000-8000-000000000091') $$,
  '42501', null, 'visiteur : ne peut pas aimer');
select throws_ok($$ select * from public.notifications $$, '42501', null, 'visiteur : aucune notification');

reset role;
select is((select count || '|' || (data->>'likes')::int from public.notifications
  where kind = 'publication.like' and subject_id = '90000000-0000-4000-8000-000000000091'), '2|2',
  'j''aime regroupés : une seule notification non lue pour l''auteur');
select is((select count(*)::int from public.notifications where kind = 'publication.like'), 2, 'publique + interne : deux notifications');

-- ---------------------------------------------------------------- commentaires
set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
insert into public.publication_comments (publication_id, body) values
  ('90000000-0000-4000-8000-000000000091', 'Bravo pour la méthode');
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
insert into public.publication_comments (publication_id, parent_id, body) values
  ('90000000-0000-4000-8000-000000000091', (select id from public.publication_comments where body = 'Bravo pour la méthode'), 'D''accord avec vous');
reset role;
select is((select count::int from public.notifications where kind = 'publication.comment' and user_id = 'b0000000-0000-4000-8000-000000000002'), 2,
  'auteur : commentaire et réponse regroupés');
select is((select data->>'excerpt' from public.notifications where kind = 'publication.reply' and user_id = 'd0000000-0000-4000-8000-000000000004'),
  'D''accord avec vous', 'auteur du commentaire : notifié de la réponse');

-- ---------------------------------------------------------------- lire, marquer, couper
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.unread_notification_count(), 3, 'Bob : 3 non lues (2 j''aime, commentaires)');
select is(public.mark_notifications_read(array[(select id from public.notifications where kind = 'publication.comment')]), 1, 'marque une notification lue');
select is(public.unread_notification_count(), 2, 'il en reste 2');
select throws_ok($$ update public.notifications set read_at = now() $$, '42501', null, 'pas de modification directe');
select is(public.mark_notifications_read(), 2, 'tout marquer lu');
select is(public.set_notification_muted(array['publication.like', 'publication.like']), array['publication.like'], 'coupe les j''aime (sans doublon)');
select throws_ok($$ select public.set_notification_muted(array['inconnu.type']) $$, '22023', null, 'type inconnu refusé');
select throws_ok($$ select public.notify('b0000000-0000-4000-8000-000000000002', null, 'publication.like', null, '{}', '/app', null) $$,
  '42501', null, 'notify : jamais appelable depuis l''API');

set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok($$ select public.toggle_publication_like('90000000-0000-4000-8000-000000000091') $$, 'Alice aime aussi');
reset role;
select is((select count(*)::int from public.notifications where kind = 'publication.like' and user_id = 'b0000000-0000-4000-8000-000000000002' and read_at is null), 0,
  'type coupé : pas de nouvelle notification');

-- ---------------------------------------------------------------- organisation
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok($$ select public.change_member_role('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'analyst') $$,
  'Alice change le rôle de Carol');
select lives_ok($$ select public.withdraw_publication('90000000-0000-4000-8000-000000000092') $$, 'Alice retire la publication de Bob');
reset role;
select is((select data->>'role' || '|' || (data->>'previous') from public.notifications where kind = 'org.role_changed' and user_id = 'c0000000-0000-4000-8000-000000000003'),
  'analyst|viewer', 'Carol : nouveau rôle et ancien rôle');
select is((select data->>'actor' from public.notifications where kind = 'publication.withdrawn' and user_id = 'b0000000-0000-4000-8000-000000000002'),
  'Alice Kabila', 'Bob : sa publication a été retirée par Alice');

delete from public.organization_members where org_id = '10000000-0000-4000-8000-000000000010' and user_id = 'c0000000-0000-4000-8000-000000000003';
select is((select data->>'org' from public.notifications where kind = 'org.removed' and user_id = 'c0000000-0000-4000-8000-000000000003'),
  'Labo Nutrition', 'Carol : retirée de l''organisation');

-- ---------------------------------------------------------------- assistance
set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select lives_ok($$ select public.create_support_ticket('bug', 'Export bloqué', 'Le bouton ne répond pas') $$, 'Dave ouvre un ticket');
reset role;
insert into public.platform_admins (user_id, role) values ('a0000000-0000-4000-8000-000000000001', 'support');
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}';
select lives_ok($$ select public.reply_support_ticket((select id from public.support_tickets where title = 'Export bloqué'), 'Note', true) $$, 'note interne');
reset role;
select is((select count(*)::int from public.notifications where user_id = 'd0000000-0000-4000-8000-000000000004' and kind like 'support.%'), 0,
  'note interne : aucune notification');
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}';
select lives_ok($$ select public.reply_support_ticket((select id from public.support_tickets where title = 'Export bloqué'), 'Corrigé, réessayez') $$, 'réponse');
select lives_ok($$ select public.platform_update_ticket((select id from public.support_tickets where title = 'Export bloqué'), 'resolved', null, false) $$, 'résolu');
reset role;
select is((select string_agg(kind, ',' order by kind) from public.notifications where user_id = 'd0000000-0000-4000-8000-000000000004' and kind like 'support.%'),
  'support.reply,support.status', 'auteur : réponse et changement d''état');
select is((select data->>'status' from public.notifications where user_id = 'd0000000-0000-4000-8000-000000000004' and kind = 'support.status'),
  'resolved', 'dernier état');

-- ---------------------------------------------------------------- ménage
update public.notifications set read_at = now() - interval '100 days' where user_id = 'b0000000-0000-4000-8000-000000000002';
select ok(public.purge_notifications() >= 1, 'purge des notifications lues depuis 90 jours');
select is((select count(*)::int from public.notifications where user_id = 'b0000000-0000-4000-8000-000000000002' and read_at < now() - interval '90 days'), 0, 'purgées');

select * from finish();
rollback;
