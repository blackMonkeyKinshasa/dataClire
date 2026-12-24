-- Pièces justificatives des dépenses (migration 20261224090000).
-- Acteurs : Alice (owner), Bob (researcher), Erin (analyst), Dave (extérieur).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-receipts');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Enquête', 'a0000000-0000-4000-8000-000000000001');
insert into public.project_expenses (id, org_id, project_id, category, label, amount, created_by) values
  ('30000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
   'transport', 'Carburant', 80000, 'a0000000-0000-4000-8000-000000000001');

\set dir '10000000-0000-4000-8000-000000000010/20000000-0000-4000-8000-000000000020/30000000-0000-4000-8000-000000000030'

-- ---------------------------------------------------------------- dépôt
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok(format($$ insert into storage.objects (bucket_id, name, metadata) values
  ('budget-receipts', '%s/40000000-0000-4000-8000-000000000041.pdf', '{"mimetype": "application/pdf", "size": 52000}') $$, :'dir'),
  'chercheur : dépose une pièce dans le dossier de la dépense');
select throws_ok(format($$ insert into storage.objects (bucket_id, name, metadata) values
  ('budget-receipts', '%s/facture.exe', '{}') $$, :'dir'), '42501', null, 'nom de fichier libre ou extension refusés');
select throws_ok($$ insert into storage.objects (bucket_id, name, metadata) values
  ('budget-receipts', '10000000-0000-4000-8000-000000000010/20000000-0000-4000-8000-000000000020/99999999-0000-4000-8000-000000000099/40000000-0000-4000-8000-000000000042.pdf', '{}') $$,
  '42501', null, 'dépense inexistante : refusé');

select is(public.add_expense_receipt('30000000-0000-4000-8000-000000000030', :'dir' || '/40000000-0000-4000-8000-000000000041.pdf', '  Reçu/station<script>.pdf ') is not null, true,
  'pièce enregistrée');
select is((select file_name || '|' || mime_type || '|' || size_bytes from public.expense_receipts), 'Reçustation<script>.pdf|application/pdf|52000',
  'nom nettoyé, type et taille relus du stockage');
select throws_ok(format($$ select public.add_expense_receipt('30000000-0000-4000-8000-000000000030', '%s/40000000-0000-4000-8000-000000000043.pdf', 'x') $$, :'dir'),
  'P0002', null, 'fichier absent du stockage : refusé');
select throws_ok($$ select public.add_expense_receipt('30000000-0000-4000-8000-000000000030',
  '10000000-0000-4000-8000-000000000010/20000000-0000-4000-8000-000000000020/31000000-0000-4000-8000-000000000031/x.pdf', 'x') $$,
  '42501', null, 'chemin d''une autre dépense : refusé');
select throws_ok($$ insert into public.expense_receipts (org_id, project_id, expense_id, storage_path, file_name, mime_type, size_bytes) values
  ('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', '30000000-0000-4000-8000-000000000030', 'x', 'x', 'application/pdf', 1) $$,
  '42501', null, 'pas d''écriture directe dans la table');

-- ---------------------------------------------------------------- lecture
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.expense_receipts), 0, 'analyste : ne voit pas les pièces');
select is((select count(*)::int from storage.objects where bucket_id = 'budget-receipts'), 0, 'analyste : ne lit pas les fichiers');
select throws_ok(format($$ select public.add_expense_receipt('30000000-0000-4000-8000-000000000030', '%s/40000000-0000-4000-8000-000000000041.pdf', 'x') $$, :'dir'),
  'P0002', null, 'analyste : ne peut pas joindre');
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'budget-receipts'), 0, 'extérieur : rien');
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.expense_receipts), 1, 'propriétaire : voit la pièce');
select is((select count(*)::int from storage.objects where bucket_id = 'budget-receipts'), 1, 'propriétaire : lit le fichier (URL signée)');

-- ---------------------------------------------------------------- limite et retrait
reset role;
insert into storage.objects (bucket_id, name, metadata)
  select 'budget-receipts', :'dir' || '/4' || lpad(g::text, 7, '0') || '-0000-4000-8000-000000000000.png', '{"mimetype": "image/png", "size": 1000}'
  from generate_series(1, 10) g;
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok(format($$ select public.add_expense_receipt('30000000-0000-4000-8000-000000000030', '%s/4' || lpad(g::text, 7, '0') || '-0000-4000-8000-000000000000.png', 'photo')
  from generate_series(1, 9) g $$, :'dir'), 'jusqu''à 10 pièces');
select throws_ok(format($$ select public.add_expense_receipt('30000000-0000-4000-8000-000000000030', '%s/40000010-0000-4000-8000-000000000000.png', 'photo') $$, :'dir'),
  '22023', null, 'la 11e est refusée');
select is(public.delete_expense_receipt((select id from public.expense_receipts where mime_type = 'application/pdf')),
  :'dir' || '/40000000-0000-4000-8000-000000000041.pdf', 'retrait : renvoie le chemin du fichier');
-- Comme l'API Storage : la suppression directe n'est permise qu'avec ce réglage ; RLS décide ensuite.
set local storage.allow_delete_query to 'true';
select lives_ok(format($$ delete from storage.objects where bucket_id = 'budget-receipts' and name = '%s/40000000-0000-4000-8000-000000000041.pdf' $$, :'dir'),
  'chercheur : supprime le fichier');
reset role;
select is((select string_agg(action, ',' order by action) from public.audit_logs where action like 'budget.receipt_%' and payload ->> 'file' is not null),
  'budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_added,budget.receipt_removed',
  'ajouts et retrait journalisés');
delete from public.project_expenses where id = '30000000-0000-4000-8000-000000000030';
select is((select count(*)::int from public.expense_receipts), 0, 'dépense supprimée : ses pièces aussi');

select * from finish();
rollback;
