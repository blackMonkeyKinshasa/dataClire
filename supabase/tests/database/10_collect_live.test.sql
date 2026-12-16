-- Collecte en direct : un signal sans donnée sur `collect:{projet}`, lisible seulement
-- par les membres qui voient le projet.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org'),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org');
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo'),
  ('11000000-0000-4000-8000-000000000011', 'team', 'Autre labo', 'autre');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('11000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000004', 'owner');
insert into public.research_projects (id, org_id, name, restricted, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', false,
   'a0000000-0000-4000-8000-000000000001');

select ok(not has_function_privilege('authenticated', 'public.collect_signal(uuid, text)', 'execute'),
  'signal : pas appelable directement');
select ok(not has_function_privilege('anon', 'public.collect_signal_trigger()', 'execute'),
  'déclencheur : pas appelable directement');

delete from realtime.messages where topic like 'collect:%';

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$ insert into public.surveys (id, org_id, project_id, title)
     values ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010',
             '20000000-0000-4000-8000-000000000020', 'Ménages') $$,
  'écriture normale malgré le signal');
select lives_ok(
  $$ select public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Awa') $$,
  'enquêteur créé');
reset role;

select is(
  (select count(*)::int from realtime.messages where topic = 'collect:20000000-0000-4000-8000-000000000020'
     and event = 'changed' and private and extension = 'broadcast'),
  2, 'un signal privé par changement (enquête, enquêteur)');
select is(
  (select count(*)::int from realtime.messages where topic like 'collect:%'
     and (payload - 'table') <> '{}'::jsonb),
  0, 'le signal ne transporte aucune donnée');

-- Lecture du canal (vérifiée par Realtime à l'abonnement) : membre oui, autre labo non.
set local role authenticated;
set local realtime.topic to 'collect:20000000-0000-4000-8000-000000000020';
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select ok((select count(*) from realtime.messages) > 0, 'membre du projet : peut écouter');
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from realtime.messages), 0, 'autre organisation : refusé');
set local realtime.topic to 'autre-sujet';
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from realtime.messages), 0, 'autre sujet : refusé');
reset role;

-- Realtime en panne : l'écriture passe quand même.
alter function realtime.send(jsonb, text, text, boolean) rename to send_off;
select lives_ok(
  $$ update public.surveys set title = 'Ménages 2' where id = '40000000-0000-4000-8000-000000000040' $$,
  'Realtime indisponible : aucune écriture bloquée');
alter function realtime.send_off(jsonb, text, text, boolean) rename to send;

select * from finish();
rollback;
