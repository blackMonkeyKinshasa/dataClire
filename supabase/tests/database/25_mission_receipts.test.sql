-- Photo du reçu des dépenses de mission (migration 20261231090000).
-- Acteurs : Bob (owner), Rita (researcher), Erin (analyst) ; Sam (superviseur, téléphone
-- f1), Tia (superviseure, téléphone f2).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('c0000000-0000-4000-8000-000000000003', 'rita@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-recus');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select set_config('t.sam_code', access_code, true), set_config('t.sam', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Sam', 'supervisor');
select set_config('t.tia_code', access_code, true), set_config('t.tia', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Tia', 'supervisor');
\o
insert into public.field_missions (org_id, project_id, agent_id, title, starts_on, ends_on, budget, created_by)
values ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', current_setting('t.sam')::uuid,
        'Bikoro', current_date - 3, current_date + 10, 500000, 'b0000000-0000-4000-8000-000000000002');
select set_config('t.mission', (select id::text from public.field_missions where title = 'Bikoro'), true);
reset role;

select is((select public from storage.buckets where id = 'mission-receipts'), false, 'bucket privé');
select is((select allowed_mime_types from storage.buckets where id = 'mission-receipts'), array['image/jpeg'], 'JPEG seulement');

-- ---------------------------------------------------------------- téléphone de Sam
set local role authenticated;
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.sam_code'));
select public.field_mission_expense('80000000-0000-4000-8000-000000000001', current_setting('t.mission')::uuid,
  current_date, 'transport', 'Moto Bikoro', 45000, '');
select public.field_mission_expense('80000000-0000-4000-8000-000000000002', current_setting('t.mission')::uuid,
  current_date, 'lodging', 'Hôtel', 80000, '');
\o
select set_config('t.path1', current_setting('t.sam') || '/80000000-0000-4000-8000-000000000001.jpg', true);
select set_config('t.path2', current_setting('t.sam') || '/80000000-0000-4000-8000-000000000002.jpg', true);

select throws_ok($$ select public.field_mission_expense_receipt('80000000-0000-4000-8000-000000000001') $$,
  'P0002', null, 'rattacher avant d''envoyer la photo : refusé');
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  current_setting('t.sam') || '/80000000-0000-4000-8000-000000000009.jpg', '{"size": 1000, "mimetype": "image/jpeg"}') $$,
  '42501', null, 'photo pour une dépense inconnue : refusée');
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  current_setting('t.sam') || '/80000000-0000-4000-8000-000000000001.png', '{"size": 1000, "mimetype": "image/png"}') $$,
  '42501', null, 'autre extension : refusée');
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  'pas-un-uuid/80000000-0000-4000-8000-000000000001.jpg', '{"size": 1000, "mimetype": "image/jpeg"}') $$,
  '42501', null, 'chemin mal formé : refusé sans erreur de conversion');
select lives_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  current_setting('t.path1'), '{"size": 182000, "mimetype": "image/jpeg"}') $$, 'Sam dépose la photo du reçu');
select is(public.field_mission_expense_receipt('80000000-0000-4000-8000-000000000001'), 'attached', 'photo rattachée');
select is(public.field_mission_expense_receipt('80000000-0000-4000-8000-000000000001'), 'attached', 'renvoi : sans effet');
select is((select (e ->> 'hasReceipt')::boolean from jsonb_array_elements(public.field_my_missions() -> 0 -> 'expenses') e
  where e ->> 'label' = 'Moto Bikoro'), true, 'Sam voit « reçu joint »');
select is((select (e ->> 'hasReceipt')::boolean from jsonb_array_elements(public.field_my_missions() -> 0 -> 'expenses') e
  where e ->> 'label' = 'Hôtel'), false, 'hôtel : sans reçu');
select is((select count(*)::int from storage.objects where bucket_id = 'mission-receipts'), 1, 'Sam relit sa photo');

-- ---------------------------------------------------------------- téléphone de Tia
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.tia_code'));
\o
select is((select count(*)::int from storage.objects where bucket_id = 'mission-receipts'), 0, 'Tia ne voit pas la photo de Sam');
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  current_setting('t.path2'), '{"size": 1000, "mimetype": "image/jpeg"}') $$, '42501', null, 'Tia ne dépose pas pour Sam');
select throws_ok($$ select public.field_mission_expense_receipt('80000000-0000-4000-8000-000000000001') $$,
  'P0002', null, 'Tia ne rattache pas la dépense de Sam');

-- ---------------------------------------------------------------- chercheurs
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'mission-receipts'), 0, 'analyste : pas de photo');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'mission-receipts'), 1, 'chercheuse : voit la photo');
select is((select receipt_size from public.mission_expenses where label = 'Moto Bikoro'), 182000, 'taille relue du stockage');
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  current_setting('t.path2'), '{"size": 1000, "mimetype": "image/jpeg"}') $$, '42501', null, 'la chercheuse ne dépose pas à la place de Sam');
select throws_ok($$ update public.mission_expenses set receipt_path = null $$, '42501', null, 'chemin non modifiable directement');
select is(public.review_mission_expense((select id from public.mission_expenses where label = 'Moto Bikoro'), true, ''), 'accepted',
  'dépense avec reçu acceptée');

-- ---------------------------------------------------------------- après examen
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
-- Comme l'API Storage : suppression permise par ce réglage, puis RLS (photo d'une dépense acceptée gardée).
set local storage.allow_delete_query to 'true';
delete from storage.objects where bucket_id = 'mission-receipts' and name = current_setting('t.path1');
select is((select count(*)::int from storage.objects where bucket_id = 'mission-receipts'), 1, 'dépense acceptée : photo gardée');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is(public.review_mission_expense((select id from public.mission_expenses where label = 'Hôtel'), false, 'Pas de reçu'), 'rejected',
  'dépense sans reçu refusée');
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('mission-receipts',
  current_setting('t.path2'), '{"size": 1000, "mimetype": "image/jpeg"}') $$, '42501', null, 'dépense examinée : plus de photo');

select * from finish();
rollback;
