-- Fonctions de recensement (migration 20270105090000, ADR 0032) : zones, affectation,
-- fiches rangées par zone, couverture, doublons de ménages.
-- Acteurs : Bob (owner), Erin (analyst), Zoé (autre organisation) ; Ali (zones de Limete)
-- et Ben (sans zone) sur téléphone.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('c0000000-0000-4000-8000-000000000009', 'zoe@example.org', false),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'INS', 'ins-census'),
  ('10000000-0000-4000-8000-000000000011', 'team', 'Autre', 'autre-census');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('10000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000009', 'owner');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Recensement', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002');

create function pg_temp.fiche(p_id text, p_answers text)
returns jsonb language sql as $$
  select jsonb_build_object('payload', p, 'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex'), 'issues', '[]'::jsonb)
  from (select '{"answers":' || p_answers || ',"completedAt":"2026-12-14T10:05:00.000Z","id":"' || p_id
          || '","startedAt":"2026-12-14T10:00:00.000Z","surveyId":"40000000-0000-4000-8000-000000000040","version":1}' as p) x;
$$;
grant execute on function pg_temp.fiche(text, text) to authenticated;
create function pg_temp.send(p_id text, p_answers text) returns jsonb language sql as $$
  select public.receive_submissions(jsonb_build_array(pg_temp.fiche(p_id, p_answers))) -> 0;
$$;
grant execute on function pg_temp.send(text, text) to authenticated;
-- Identifiants des zones, lus une fois par l'administrateur (le téléphone ne lit pas les zones).
create function pg_temp.zone(p_path text) returns text language sql as $$
  select current_setting('t.zone_' || replace(p_path, '/', '_'), true);
$$;
grant execute on function pg_temp.zone(text) to authenticated;

-- ---------------------------------------------------------------- zones
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.publish_survey_version('40000000-0000-4000-8000-000000000040',
  '{"questions": [{"id": "q1", "name": "chef", "type": "text", "label": "Chef de ménage"}, {"id": "q2", "name": "gps", "type": "geopoint", "label": "Position"}]}', 's1');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben_code', access_code, true), set_config('t.ben', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
\o
select is(public.import_geo_zones('20000000-0000-4000-8000-000000000020', '{Province,Commune,ZD}', '[
  {"codes": ["KN", "LIM", "01"], "names": ["Kinshasa", "Limete", "ZD 01"], "expected": 120, "lat": -4.35, "lng": 15.34},
  {"codes": ["KN", "LIM", "02"], "names": ["Kinshasa", "Limete", "ZD 02"], "expected": 80},
  {"codes": ["KN", "GOM", "01"], "names": ["Kinshasa", "Gombe", "ZD 01"], "expected": 50},
  {"codes": ["HK", "LSH", "01"], "names": ["Haut-Katanga", "Lubumbashi", "ZD 01"], "expected": 200}
]') -> 'zones', '9'::jsonb, 'import : 2 provinces, 3 communes, 4 zones de dénombrement');
select is(public.import_geo_zones('20000000-0000-4000-8000-000000000020', '{Province,Commune,ZD}', '[
  {"codes": ["KN", "LIM", "02"], "names": ["Kinshasa", "Limete", "ZD 02"], "expected": 90}
]') -> 'created', '0'::jsonb, 'réimport : mise à jour, aucun doublon');
select is((select expected from public.geo_zones where path = 'KN/LIM/02'), 90, 'ménages attendus mis à jour');
select throws_ok($$ select public.import_geo_zones('20000000-0000-4000-8000-000000000020', '{Province}', '[{"codes": ["K N"], "names": ["x"]}]') $$,
  '22023', null, 'code de zone invalide refusé');
select throws_ok($$ select public.import_geo_zones('20000000-0000-4000-8000-000000000020', '{Province}', '[{"codes": ["A", "B"], "names": ["a", "b"]}]') $$,
  '22023', null, 'plus de niveaux que prévu : refusé');
select is(public.zone_label('20000000-0000-4000-8000-000000000020', 'KN/LIM/01'), 'Kinshasa › Limete › ZD 01', 'libellé complet');
reset role;
select count(set_config('t.zone_' || replace(path, '/', '_'), id::text, true)) from public.geo_zones;
insert into public.survey_assignments (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid);

set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.geo_zones), 9, 'analyste : lit les zones');
select throws_ok($$ select public.import_geo_zones('20000000-0000-4000-8000-000000000020', '{Province}', '[{"codes": ["X"], "names": ["x"]}]') $$,
  '42501', null, 'analyste : n''importe pas de zones');
select throws_ok($$ select public.set_zone_assignment('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN/LIM')::uuid, current_setting('t.ali')::uuid, true) $$,
  '42501', null, 'analyste : n''affecte pas');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select is((select count(*)::int from public.geo_zones), 0, 'autre organisation : aucune zone visible');
reset role;

-- ---------------------------------------------------------------- affectation
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ select public.set_zone_assignment('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN/LIM')::uuid, current_setting('t.ali')::uuid, true) $$,
  'Ali : commune de Limete');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ali_code'))), 'Ali', 'Ali : connecté');
select results_eq($$ select path, label from public.field_my_zones() order by path $$,
  $$ values ('KN/LIM/01'::text, 'Kinshasa › Limete › ZD 01'::text), ('KN/LIM/02', 'Kinshasa › Limete › ZD 02') $$,
  'téléphone : les zones de dénombrement de sa commune');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', format('{"chef": "Mbala", "gps": {"lat": -4.35, "lng": 15.34}, "_zone": "%s"}', pg_temp.zone('KN/LIM/01'))) ->> 'status',
  'stored', 'fiche dans sa zone : reçue');
select is(pg_temp.send('50000000-0000-4000-8000-000000000002', format('{"chef": "Kasongo", "gps": {"lat": -4.35005, "lng": 15.34004}, "_zone": "%s"}', pg_temp.zone('KN/LIM/01'))) ->> 'status',
  'stored', '2e fiche, à 7 m de la 1re');
select is(pg_temp.send('50000000-0000-4000-8000-000000000003', format('{"chef": "mbala ", "_zone": "%s"}', pg_temp.zone('KN/LIM/01'))) ->> 'status',
  'stored', '3e fiche, même chef de ménage que la 1re');
select is(pg_temp.send('50000000-0000-4000-8000-000000000004', format('{"chef": "Ilunga", "_zone": "%s"}', pg_temp.zone('KN/GOM/01'))) ->> 'status',
  'review', 'fiche hors de ses zones : reçue, à vérifier');
select is(pg_temp.send('50000000-0000-4000-8000-000000000005', '{"chef": "Tshala", "_zone": "pas-une-zone"}') ->> 'status',
  'review', 'zone inconnue : reçue, à vérifier');
select is(pg_temp.send('50000000-0000-4000-8000-000000000006', '{"chef": "Sans zone"}') ->> 'status', 'stored', 'fiche sans zone : reçue');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ben_code'))), 'Ben', 'Ben : connecté');
select is((select count(*)::int from public.field_my_zones()), 0, 'Ben : aucune zone confiée');
select is(pg_temp.send('50000000-0000-4000-8000-000000000007', format('{"chef": "Banza", "_zone": "%s"}', pg_temp.zone('HK/LSH/01'))) ->> 'status',
  'stored', 'sans affectation de zone : toute zone du projet acceptée');
reset role;

select results_eq($$ select id::text, zone_path from public.submissions where id::text like '50000000%' order by id $$,
  $$ values ('50000000-0000-4000-8000-000000000001', 'KN/LIM/01'::text), ('50000000-0000-4000-8000-000000000002', 'KN/LIM/01'),
            ('50000000-0000-4000-8000-000000000003', 'KN/LIM/01'), ('50000000-0000-4000-8000-000000000004', 'KN/GOM/01'),
            ('50000000-0000-4000-8000-000000000005', null), ('50000000-0000-4000-8000-000000000006', null),
            ('50000000-0000-4000-8000-000000000007', 'HK/LSH/01') $$,
  'fiches rangées dans leur zone');
select ok((select server_issues @> '[{"issue": "zone_not_assigned"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000004'), 'indice : hors affectation');
select ok((select server_issues @> '[{"issue": "unknown_zone"}]' from public.submissions where id = '50000000-0000-4000-8000-000000000005'), 'indice : zone inconnue');
select ok((select bool_and(sample_bucket between 0 and 99) from public.submissions), 'échantillon : 0 à 99');

-- Correction : la fiche change de zone, la couverture suit.
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(pg_temp.send('50000000-0000-4000-8000-000000000006', format('{"chef": "Sans zone", "_zone": "%s"}', pg_temp.zone('KN/LIM/02'))) ->> 'status',
  'review', 'correction : zone ajoutée');
reset role;
select is((select count(*) from (
  select survey_id, zone_id, count(*) n from public.submissions where zone_id is not null group by 1, 2
) a full join public.zone_stats b using (survey_id, zone_id) where a.n is distinct from b.received and coalesce(b.received, 0) + coalesce(a.n, 0) > 0), 0::bigint,
  'fiches par zone : synthèse identique aux fiches');

-- ---------------------------------------------------------------- couverture
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select results_eq(
  $$ select i ->> 'code', (i ->> 'expected')::int, (i ->> 'received')::int, (i ->> 'children')::int
     from jsonb_array_elements(public.zone_coverage('40000000-0000-4000-8000-000000000040') -> 'items') i $$,
  $$ values ('HK'::text, 200, 1, 1), ('KN', 260, 5, 2) $$, 'provinces : attendus, reçus, sous-zones');
select is(public.zone_coverage('40000000-0000-4000-8000-000000000040') -> 'unzoned', '1'::jsonb, 'fiches sans zone');
select is(public.zone_coverage('40000000-0000-4000-8000-000000000040') -> 'levels', '["Province", "Commune", "ZD"]'::jsonb, 'noms des niveaux');
select results_eq(
  $$ select i ->> 'name', (i ->> 'expected')::int, (i ->> 'received')::int
     from jsonb_array_elements(public.zone_coverage('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN')::uuid) -> 'items') i $$,
  $$ values ('Gombe'::text, 50, 1), ('Limete', 210, 4) $$, 'Kinshasa : par commune');
select results_eq(
  $$ select i ->> 'code', (i ->> 'received')::int, (i ->> 'children')::int
     from jsonb_array_elements(public.zone_coverage('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN/LIM')::uuid) -> 'items') i $$,
  $$ values ('01'::text, 3, 0), ('02', 1, 0) $$, 'Limete : par zone de dénombrement');
select is(public.zone_coverage('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN/LIM')::uuid) -> 'parent' ->> 'label', 'Kinshasa › Limete', 'fil d''Ariane');

-- ---------------------------------------------------------------- doublons
select results_eq(
  $$ select a_id::text, b_id::text, reason from public.household_duplicates('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN/LIM')::uuid, 'gps', '{chef}') order by reason $$,
  $$ values ('50000000-0000-4000-8000-000000000001'::text, '50000000-0000-4000-8000-000000000002'::text, 'gps'::text),
            ('50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', 'keys') $$,
  'doublons : même position (7 m) et même chef de ménage');
select ok((select distance_m between 5 and 9 from public.household_duplicates('40000000-0000-4000-8000-000000000040', null, 'gps', '{}') limit 1),
  'distance calculée en mètres');
select is((select count(*)::int from public.household_duplicates('40000000-0000-4000-8000-000000000040', null, 'gps', '{}', 5)), 0, 'à 5 m près : pas de doublon');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select throws_ok($$ select * from public.household_duplicates('40000000-0000-4000-8000-000000000040', null, 'gps', '{}') $$,
  'P0002', null, 'autre organisation : pas de doublons à lire');
select throws_ok($$ select public.zone_coverage('40000000-0000-4000-8000-000000000040') $$, 'P0002', null, 'autre organisation : pas de couverture');
reset role;

-- ---------------------------------------------------------------- effacement
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ select public.clear_geo_zones('20000000-0000-4000-8000-000000000020') $$,
  '55000', null, 'zones déjà utilisées par des fiches : pas d''effacement');
select lives_ok($$ select public.set_zone_assignment('40000000-0000-4000-8000-000000000040', pg_temp.zone('KN/LIM')::uuid, current_setting('t.ali')::uuid, false) $$,
  'affectation retirée');
reset role;
select is((select count(*)::int from public.survey_zone_assignments), 0, 'plus d''affectation');

select * from finish();
rollback;
