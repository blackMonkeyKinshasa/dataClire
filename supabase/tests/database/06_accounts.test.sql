-- Comptes : téléphone facultatif, Google, choix cloud / local, santé.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();
-- La tâche pg_cron « dataclira-db-health » ajoute ses propres contrôles toutes les 5 minutes :
-- table verrouillée et vidée le temps du test (tout est annulé à la fin).
lock table public.health_checks in share row exclusive mode;
delete from public.health_checks;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', '{"full_name": "Alice", "phone": "+243 81 234 5678"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', '{"name": "Bob Google", "phone": "pas un numéro"}'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', '{}');

select is((select phone from public.profiles where email = 'alice@example.org'), '+243812345678', 'téléphone normalisé');
select is((select phone from public.profiles where email = 'bob@example.org'), null, 'téléphone invalide ignoré (facultatif)');
select is((select full_name from public.profiles where email = 'bob@example.org'), 'Bob Google', 'nom fourni par Google');
select is((select default_storage::text from public.organizations where kind = 'personal' limit 1), 'local',
  'espace personnel : local par défaut');

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok($$ select public.create_team_organization('Labo', 'labo') $$, 'organisation d''équipe');
select is((select default_storage::text from public.organizations where slug = 'labo'), 'cloud', 'équipe : cloud par défaut');
select lives_ok($$ update public.organizations set default_storage = 'local' where slug = 'labo' $$, 'owner : change le défaut');
select lives_ok($$ update public.profiles set phone = '+33612345678', storage_preference = 'cloud'
                   where id = 'a0000000-0000-4000-8000-000000000001' $$, 'chacun modifie son téléphone et sa préférence');
select throws_ok($$ update public.profiles set phone = '0612' where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'téléphone au format international seulement');
select lives_ok($$ update public.profiles set phone = null where id = 'a0000000-0000-4000-8000-000000000001' $$,
  'téléphone retirable');
select throws_ok($$ select public.record_db_health() $$, '42501', null, 'santé : serveur seulement');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
update public.organizations set default_storage = 'cloud' where slug = 'labo';
reset role;
select is((select default_storage::text from public.organizations where slug = 'labo'), 'local',
  'non-membre : ne change rien');

select is(public.record_db_health() ->> 'jobs', 'ok', 'santé de la base enregistrée');
select is((select count(*)::int from public.health_checks), 3, 'trois composants contrôlés');

select * from finish();
rollback;
