-- Fichiers joints des fiches (migration 20270107090000, ADR 0034).
-- Acteurs : Bob (owner), Erin (analyst), Omar (sans organisation) ; Ali et Ben
-- (enquêteurs, téléphones f2 et f3).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false),
  ('a0000000-0000-4000-8000-000000000009', 'omar@example.org', false),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);
insert into public.organizations (id, kind, name, slug)
values ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-medias');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Ménages', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002');

create function pg_temp.fiche(p_id text, p_answers text)
returns jsonb language sql as $$
  select jsonb_build_object('payload', p, 'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex'), 'issues', '[]'::jsonb)
  from (select '{"answers":' || p_answers || ',"completedAt":"2026-12-14T10:05:00.000Z","id":"' || p_id
          || '","startedAt":"2026-12-14T10:00:00.000Z","surveyId":"40000000-0000-4000-8000-000000000040","version":1}' as p) x;
$$;
grant execute on function pg_temp.fiche(text, text) to authenticated;
create function pg_temp.put(p_name text, p_mime text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values ('survey-media', p_name, jsonb_build_object('size', 1000, 'mimetype', p_mime));
$$;
grant execute on function pg_temp.put(text, text) to authenticated;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.publish_survey_version('40000000-0000-4000-8000-000000000040', '{"questions": [
  {"id": "q1", "name": "nom", "type": "text", "label": "Nom"},
  {"id": "q2", "name": "photo", "type": "photo", "label": "Photo du ménage"},
  {"id": "q3", "name": "accord", "type": "signature", "label": "Signature"},
  {"id": "q4", "name": "entretien", "type": "audio", "label": "Entretien"}]}', 's1');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben_code', access_code, true), set_config('t.ben', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
\o
insert into public.survey_assignments (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid);
reset role;

select is((select public from storage.buckets where id = 'survey-media'), false, 'bucket privé');
select is((select file_size_limit from storage.buckets where id = 'survey-media'), 52428800::bigint, '50 Mio au plus');
select ok(not exists (select 1 from storage.buckets where id = 'survey-media' and 'image/svg+xml' = any(allowed_mime_types)), 'SVG refusé (script possible)');
select ok(not exists (select 1 from storage.buckets where id = 'survey-media' and 'text/html' = any(allowed_mime_types)), 'HTML refusé');

select set_config('t.dir', '40000000-0000-4000-8000-000000000040/70000000-0000-4000-8000-000000000001/', true);
select set_config('t.photo', current_setting('t.dir') || '0f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg', true);
select set_config('t.sign', current_setting('t.dir') || '1f8e3f5c-2b1a-4c3d-9e8f-123456789abc.png', true);

-- ---------------------------------------------------------------- téléphone d'Ali
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.ali_code'));
\o
select throws_ok($$ select pg_temp.put(current_setting('t.photo'), 'image/jpeg') $$, '42501', null, 'avant la fiche : fichier refusé');
select is(public.receive_submissions(jsonb_build_array(pg_temp.fiche('70000000-0000-4000-8000-000000000001',
  '{"accord":"1f8e3f5c-2b1a-4c3d-9e8f-123456789abc.png","nom":"2f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg","photo":"0f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg"}'))) -> 0 ->> 'status',
  'stored', 'fiche reçue');
select lives_ok($$ select pg_temp.put(current_setting('t.photo'), 'image/jpeg') $$, 'photo désignée par la fiche : acceptée');
select lives_ok($$ select pg_temp.put(current_setting('t.sign'), 'image/png') $$, 'signature désignée par la fiche : acceptée');
select throws_ok($$ select pg_temp.put(current_setting('t.dir') || '3f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg', 'image/jpeg') $$,
  '42501', null, 'fichier que la fiche ne désigne pas : refusé');
select throws_ok($$ select pg_temp.put(current_setting('t.dir') || '2f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg', 'image/jpeg') $$,
  '42501', null, 'nom glissé dans une réponse texte : refusé (pas une question à fichier)');
select throws_ok($$ select pg_temp.put('40000000-0000-4000-8000-000000000041/70000000-0000-4000-8000-000000000001/0f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg', 'image/jpeg') $$,
  '42501', null, 'autre enquête dans le chemin : refusé');
select throws_ok($$ select pg_temp.put(current_setting('t.dir') || '../x.jpg', 'image/jpeg') $$, '42501', null, 'chemin détourné : refusé');
update storage.objects set metadata = '{}' where bucket_id = 'survey-media';
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media' and metadata = '{}'), 0, 'pas de remplacement (aucune règle de mise à jour)');
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 2, 'Ali relit ses fichiers');
reset role;

-- Le mauvais type de fichier pour la question : refusé même désigné par la fiche.
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(public.receive_submissions(jsonb_build_array(pg_temp.fiche('70000000-0000-4000-8000-000000000002',
  '{"photo":"4f8e3f5c-2b1a-4c3d-9e8f-123456789abc.png","entretien":"5f8e3f5c-2b1a-4c3d-9e8f-123456789abc.m4a"}'))) -> 0 ->> 'status',
  'stored', 'fiche reçue');
select throws_ok($$ select pg_temp.put('40000000-0000-4000-8000-000000000040/70000000-0000-4000-8000-000000000002/4f8e3f5c-2b1a-4c3d-9e8f-123456789abc.png', 'image/png') $$,
  '42501', null, 'PNG pour une question photo : refusé');
select lives_ok($$ select pg_temp.put('40000000-0000-4000-8000-000000000040/70000000-0000-4000-8000-000000000002/5f8e3f5c-2b1a-4c3d-9e8f-123456789abc.m4a', 'audio/mp4') $$,
  'son de l''entretien : accepté');
select throws_ok($$ select pg_temp.put('40000000-0000-4000-8000-000000000040/70000000-0000-4000-8000-000000000002/5f8e3f5c-2b1a-4c3d-9e8f-123456789abc.m4a', 'audio/mp4') $$,
  '23505', null, 'même nom une seconde fois : pas de remplacement');
reset role;

-- ---------------------------------------------------------------- Ben, autre enquêteur
set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
\o /dev/null
select public.claim_field_access(current_setting('t.ben_code'));
\o
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 0, 'Ben ne voit pas les fichiers d''Ali');
select throws_ok($$ select pg_temp.put(current_setting('t.dir') || '6f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg', 'image/jpeg') $$,
  '42501', null, 'Ben ne dépose rien dans une fiche d''Ali');
set local storage.allow_delete_query to 'true';
delete from storage.objects where bucket_id = 'survey-media';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 3, 'Ben n''efface rien');

-- ---------------------------------------------------------------- membres
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 3, 'analyste : lit les fichiers des fiches');
set local storage.allow_delete_query to 'true';
delete from storage.objects where bucket_id = 'survey-media';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 3, 'analyste : n''efface rien');

set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 0, 'extérieur : rien');
select throws_ok($$ select pg_temp.put(current_setting('t.photo'), 'image/jpeg') $$, '42501', null, 'extérieur : aucun dépôt');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 3, 'propriétaire : lit les fichiers');
select throws_ok($$ select pg_temp.put(current_setting('t.dir') || '7f8e3f5c-2b1a-4c3d-9e8f-123456789abc.jpg', 'image/jpeg') $$,
  '42501', null, 'membre : ne dépose pas à la place de l''enquêteur');
set local storage.allow_delete_query to 'true';
delete from storage.objects where bucket_id = 'survey-media' and name = current_setting('t.sign');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'survey-media'), 2, 'chercheur : efface un fichier (demande d''effacement)');

select * from finish();
rollback;
