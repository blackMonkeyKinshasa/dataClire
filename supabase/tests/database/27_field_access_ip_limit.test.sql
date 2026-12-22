-- Connexion des téléphones : limites par session et par adresse IP, plus de blocage global
-- (migration 20270102090000).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false);
insert into public.organizations (id, kind, name, slug) values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-acces');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002');
-- 70 sessions anonymes (attaquant) + celle d'une enquêtrice légitime.
insert into auth.users (id, is_anonymous)
select ('a0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, true from generate_series(1, 72) i;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select set_config('t.code', access_code, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Awa', 'enumerator');
\o
reset role;

select ok(not has_function_privilege('authenticated', 'public.request_client_ip()', 'execute'), 'adresse du client : fonction interne');

-- L'attaquant : 70 sessions × 8 mauvais codes, chacune depuis une adresse différente (560 échecs).
create function pg_temp.attack() returns void language plpgsql as $$
declare i int; j int;
begin
  for i in 1 .. 70 loop
    perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-' || lpad(i::text, 12, '0'), 'role', 'authenticated')::text, true);
    perform set_config('request.headers', json_build_object('cf-connecting-ip', '198.51.100.' || i)::text, true);
    for j in 1 .. 8 loop
      perform public.claim_field_access('AAAA-BBBB-' || lpad(j::text, 4, '0'));
    end loop;
  end loop;
end $$;
set local role authenticated;
select lives_ok('select pg_temp.attack()', '560 échecs répartis : aucun blocage global');
reset role;
select is((select count(*)::int from public.field_access_attempts where not succeeded
  and user_id::text like 'a0000000-0000-4000-8000-%'), 560, 'tous les essais sont enregistrés');

-- L'enquêtrice se connecte quand même, depuis son téléphone.
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000071", "role": "authenticated"}';
set local request.headers to '{"cf-connecting-ip": "203.0.113.7"}';
select is((select display_name from public.claim_field_access(current_setting('t.code'))), 'Awa', 'l''enquêtrice légitime n''est pas bloquée');

-- Une session : 8 échecs, puis refus.
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
set local request.headers to '{"cf-connecting-ip": "198.51.100.200"}';
select throws_ok($$ select * from public.claim_field_access('AAAA-BBBB-CCCC') $$, '54000', null, 'session : bloquée après 8 échecs');

-- Une adresse : 300 échecs (sessions différentes ; seuil relevé par la migration 20270106 pour les adresses partagées des opérateurs), puis refus même avec une nouvelle session.
reset role;
insert into public.field_access_attempts (user_id, succeeded, ip, at)
select ('a0000000-0000-4000-8000-' || lpad((10 + i % 3)::text, 12, '0'))::uuid, false, '192.0.2.50', now() - interval '1 minute' from generate_series(1, 300) i;
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000072", "role": "authenticated"}';
set local request.headers to '{"cf-connecting-ip": "192.0.2.50"}';
select throws_ok($$ select * from public.claim_field_access('AAAA-BBBB-CCCC') $$, '54000', null, 'adresse : bloquée après 300 échecs');
set local request.headers to '{"cf-connecting-ip": "192.0.2.51"}';
select lives_ok($$ select * from public.claim_field_access('AAAA-BBBB-CCCC') $$, 'autre adresse, même session neuve : pas bloquée');
set local request.headers to '{"cf-connecting-ip": "pas une adresse"}';
select lives_ok($$ select * from public.claim_field_access('AAAA-BBBB-DDDD') $$, 'adresse illisible : ignorée, la limite par session reste');

reset role;
select * from finish();
rollback;
