-- Vérification des organisations (migration 20261219090000, ADR 0014).
-- Acteurs : Alice (owner du labo), Bob (researcher), Dave (extérieur), Sam (équipe DataClira, support).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false, '{"full_name": "Alice Kabila"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false, '{"full_name": "Bob Mukendi"}'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false, '{}'),
  ('5a000000-0000-4000-8000-000000000005', 'sam@example.org', false, '{"full_name": "Sam Support"}');
insert into public.platform_admins (user_id, role) values ('5a000000-0000-4000-8000-000000000005', 'support');

insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo Nutrition', 'labo-verification');
-- Logo exigé pour demander la vérification (migration 20261221090000).
update public.organizations set logo_path = '10000000-0000-4000-8000-000000000010/logo-1.png'
where id = '10000000-0000-4000-8000-000000000010';
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher');
-- Publication déjà en ligne avant la vérification.
insert into public.publications (id, org_id, title, visibility, access, status, completeness, storage_path, published_at, created_by)
values ('90000000-0000-4000-8000-000000000091', '10000000-0000-4000-8000-000000000010', 'Enquête publique', 'public', 'read',
  'published', 95, 'org/10000000-0000-4000-8000-000000000010/publications/90000000-0000-4000-8000-000000000091/report.pdf', now(),
  'b0000000-0000-4000-8000-000000000002');

set local role authenticated;

-- ---------------------------------------------------------------- demande
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Nutrition ASBL',
  'ngo', 'cd', 'contact@labo.example.org') $$, '42501', null, 'researcher : ne demande pas la vérification');

set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok($$ select public.request_org_verification(
  (select id from public.organizations where kind = 'personal' and slug like '%' and id in
    (select org_id from public.organization_members where user_id = 'a0000000-0000-4000-8000-000000000001' and role = 'owner')
    and kind = 'personal' limit 1), 'Alice', 'other', 'CD', 'alice@example.org') $$,
  '22023', null, 'espace personnel : pas de vérification');
select throws_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Nutrition ASBL',
  'ngo', 'CD', 'pas-un-email') $$, '23514', null, 'e-mail de contact contrôlé');
select lives_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Nutrition ASBL',
  'ngo', 'cd', ' Contact@Labo.example.org ', 'RCCM-123', 'https://labo.example.org', 'Directrice',
  'https://registre.example.org/labo', 'ONG de recherche en nutrition') $$, 'owner : demande la vérification');
select is((select country || ' ' || contact_email from public.organization_verifications), 'CD contact@labo.example.org',
  'pays et e-mail normalisés');
select throws_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Nutrition ASBL',
  'ngo', 'CD', 'contact@labo.example.org') $$, '22023', null, 'une seule demande en cours');
select throws_ok($$ insert into public.organization_verifications (org_id, legal_name, category, country, contact_email)
  values ('10000000-0000-4000-8000-000000000010', 'X', 'ngo', 'CD', 'a@b.org') $$, '42501', null, 'pas d''écriture directe');
select throws_ok($$ update public.organizations set verified_at = now() where id = '10000000-0000-4000-8000-000000000010' $$,
  '42501', null, 'owner : ne se vérifie pas lui-même');

set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.organization_verifications), 0, 'extérieur : ne voit pas la demande');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.organization_verifications), 0, 'researcher : ne voit pas la demande');

-- ---------------------------------------------------------------- examen
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select * from public.platform_org_verifications() $$, '42501', null, 'équipe : double authentification exigée');
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000005", "role": "authenticated", "aal": "aal2"}';
select is((select org_name || ' / ' || requester_name || ' / ' || members from public.platform_org_verifications()),
  'Labo Nutrition / Alice Kabila / 2', 'équipe : file d''examen avec repères');
select throws_ok($$ select public.platform_review_org_verification((select id from public.organization_verifications), false, '') $$,
  '22023', null, 'refus : motif obligatoire');
select lives_ok($$ select public.platform_review_org_verification((select id from public.organization_verifications), true, null) $$,
  'équipe : approuve');
select throws_ok($$ select public.platform_review_org_verification((select id from public.organization_verifications), true, null) $$,
  'P0002', null, 'déjà examinée');
select is((select count(*)::int from public.platform_audit_logs where action = 'org.verified'), 1, 'approbation journalisée');

-- Vérifiée : badge sur l'organisation et ses publications, même déjà en ligne, et sur les nouvelles.
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select ok((select verified_at is not null from public.organizations where id = '10000000-0000-4000-8000-000000000010'),
  'membre : voit que son organisation est vérifiée');
select lives_ok($$ insert into public.publications (id, org_id, title, visibility, access, created_by) values
  ('90000000-0000-4000-8000-000000000092', '10000000-0000-4000-8000-000000000010', 'Brouillon', 'internal', 'read',
   'b0000000-0000-4000-8000-000000000002') $$, 'nouvelle publication');
select is((select publisher_verified from public.publications where id = '90000000-0000-4000-8000-000000000092'), true,
  'nouvelle publication : mention vérifiée posée par la base');
select throws_ok($$ insert into public.publications (org_id, title, visibility, access, created_by, publisher_verified) values
  ('10000000-0000-4000-8000-000000000010', 'Triche', 'internal', 'read', 'b0000000-0000-4000-8000-000000000002', true) $$,
  '42501', null, 'mention non modifiable par le client');
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select is((select publisher_verified from public.publications where id = '90000000-0000-4000-8000-000000000091'), true,
  'visiteur sans compte : voit la mention sur la publication déjà en ligne');
set local role authenticated;

-- Renommer retire la vérification (et la mention).
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Nutrition ASBL',
  'ngo', 'CD', 'contact@labo.example.org') $$, '22023', null, 'déjà vérifiée : pas de nouvelle demande');
update public.organizations set name = 'Autre nom' where id = '10000000-0000-4000-8000-000000000010';
select ok((select verified_at is null from public.organizations where id = '10000000-0000-4000-8000-000000000010'),
  'renommée : vérification retirée');
select is((select status::text from public.organization_verifications order by created_at limit 1), 'revoked', 'demande marquée retirée');
select is((select count(*)::int from public.publications where publisher_verified), 0, 'mention retirée des publications');

-- Nouvelle demande, retirée par l'owner, puis une autre refusée avec motif.
select lives_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Autre nom ASBL',
  'ngo', 'CD', 'contact@labo.example.org') $$, 'nouvelle demande après renommage');
select lives_ok($$ select public.withdraw_org_verification((select id from public.organization_verifications where status = 'pending')) $$,
  'owner : retire sa demande');
select lives_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Autre nom ASBL',
  'ngo', 'CD', 'contact@labo.example.org') $$, 'troisième demande de la semaine');
select throws_ok($$ select public.withdraw_org_verification((select id from public.organization_verifications where status = 'withdrawn')) $$,
  'P0002', null, 'demande déjà retirée');

set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000005", "role": "authenticated", "aal": "aal2"}';
select lives_ok($$ select public.platform_review_org_verification((select id from public.organization_verifications where status = 'pending'),
  false, 'Site officiel introuvable') $$, 'équipe : refuse avec motif');
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is((select review_note from public.organization_verifications where status = 'rejected'), 'Site officiel introuvable',
  'owner : lit le motif du refus');
select throws_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Autre nom ASBL',
  'ngo', 'CD', 'contact@labo.example.org') $$, '54000', null, 'au plus 3 demandes par semaine');

-- Retrait du badge par l'équipe.
reset role;
update public.organizations set verified_at = now() where id = '10000000-0000-4000-8000-000000000010';
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select public.platform_revoke_org_verification('10000000-0000-4000-8000-000000000010', 'Abus signalé') $$,
  '42501', null, 'owner : ne retire pas un badge (pas de l''équipe)');
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000005", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select public.platform_revoke_org_verification('10000000-0000-4000-8000-000000000010', '') $$,
  '22023', null, 'retrait : motif obligatoire');
select lives_ok($$ select public.platform_revoke_org_verification('10000000-0000-4000-8000-000000000010', 'Abus signalé') $$,
  'équipe : retire le badge');
select is((select count(*)::int from public.publications where publisher_verified), 0, 'retrait : mention retirée');

select * from finish();
rollback;
