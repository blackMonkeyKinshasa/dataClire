-- Profil complété à la première connexion ; localisation privée.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', '{}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', '{}');

select is((select onboarded_at from public.profiles where email = 'alice@example.org'), null,
  'nouveau compte : profil à compléter');

-- Alice et Bob dans la même équipe : profils visibles entre eux.
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select public.create_team_organization('Labo', 'labo');
reset role;
insert into public.organization_members (org_id, user_id, role)
  select id, 'b0000000-0000-4000-8000-000000000002', 'viewer' from public.organizations where slug = 'labo';

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok($$ update public.profiles set onboarded_at = now() where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'date de complétion : seulement par complete_profile');
select throws_ok($$ select public.complete_profile('A', 'INRB', 'Nutrition', 'CD') $$,
  '22023', null, 'nom complet requis');
select throws_ok($$ select public.complete_profile('Alice Mbuyi', 'INRB', 'Nutrition', 'Congo') $$,
  '22023', null, 'pays en code ISO');
select throws_ok($$ select public.complete_profile('Alice Mbuyi', 'INRB', 'Nutrition', 'CD', null, null, '0812') $$,
  '23514', null, 'téléphone au format international');
select lives_ok($$ select public.complete_profile('Alice Mbuyi', 'INRB', 'Nutrition', 'cd', 'Kinshasa', 'Kinshasa',
  '+243 81 234 5678', 'ip') $$, 'fiche complétée');
select ok((select onboarded_at is not null from public.profiles where id = 'a0000000-0000-4000-8000-000000000001'),
  'profil marqué complet');
select is((select country || '|' || phone from public.profiles where id = 'a0000000-0000-4000-8000-000000000001'),
  'CD|+243812345678', 'pays et téléphone normalisés');
select is((select city || '|' || source::text from public.profile_locations), 'Kinshasa|ip', 'localisation enregistrée');
select throws_ok($$ insert into public.profile_locations (user_id, country) values ('a0000000-0000-4000-8000-000000000001', 'FR') $$,
  '42501', null, 'localisation : écrite par complete_profile seulement');
select lives_ok($$ select public.complete_profile('Alice Mbuyi', 'INRB', null, 'FR', null, 'Lyon') $$, 'fiche corrigée');
select is((select country || '|' || city || '|' || source::text from public.profile_locations), 'FR|Lyon|manual',
  'localisation corrigée');
select is((select count(*)::int from public.profile_locations), 1, 'une ligne par personne');

set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select full_name from public.profiles where id = 'a0000000-0000-4000-8000-000000000001'), 'Alice Mbuyi',
  'collègue : voit le nom');
select is((select count(*)::int from public.profile_locations), 0, 'collègue : ne voit pas la ville');

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select throws_ok($$ select public.complete_profile('X Y', null, null, 'FR') $$, '42501', null, 'visiteur : refusé');
reset role;

select * from finish();
rollback;
