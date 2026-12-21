-- Collecte terrain (ADR 0010) : enquêtes, codes d'accès, réception, lien public.
-- Acteurs : Alice (owner du labo), Bob (researcher), Carol (viewer), Eve (analyst),
-- Dave (owner d'un autre labo), Zoé et Yann (sessions anonymes de téléphone),
-- Paul (session anonyme d'un répondant public).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'eve@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);

select is((select count(*)::int from public.profiles), 5, 'sessions anonymes : ni profil…');
select is((select count(*)::int from public.organizations where kind = 'personal'), 5, '… ni espace personnel');

insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo'),
  ('11000000-0000-4000-8000-000000000011', 'team', 'Autre labo', 'autre');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('11000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000004', 'owner');
insert into public.research_projects (id, org_id, name, restricted, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Enquête nutrition', false,
   'a0000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000030', '10000000-0000-4000-8000-000000000010', 'Restreint', true,
   'a0000000-0000-4000-8000-000000000001');

-- Fiche prête à envoyer : payload canonique + empreinte, comme le téléphone.
create function pg_temp.fiche(p_id text, p_survey text, p_version int, p_answers text)
returns jsonb language sql as $$
  select jsonb_build_object(
    'payload', p,
    'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex'),
    'issues', '[]'::jsonb)
  from (select '{"answers":' || p_answers || ',"completedAt":"2026-12-14T10:05:00.000Z","id":"' || p_id
          || '","startedAt":"2026-12-14T10:00:00.000Z","surveyId":"' || p_survey
          || '","version":' || p_version || '}' as p) x;
$$;
grant execute on function pg_temp.fiche(text, text, int, text) to authenticated;

-- ---------------------------------------------------------------- Bob prépare l'enquête
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok(
  $$ insert into public.surveys (id, org_id, project_id, title)
     values ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010',
             '20000000-0000-4000-8000-000000000020', 'Ménages') $$,
  'researcher : crée une enquête');
select throws_ok(
  $$ update public.surveys set status = 'open' where id = '40000000-0000-4000-8000-000000000040' $$,
  '22023', null, 'pas d''ouverture sans version publiée');
select throws_ok(
  $$ select public.publish_survey_version('40000000-0000-4000-8000-000000000040', '{"questions": []}', 's') $$,
  '22023', null, 'pas de publication d''un questionnaire vide');
select is(
  public.publish_survey_version('40000000-0000-4000-8000-000000000040',
    '{"questions": [{"id": "q1", "name": "age", "type": "integer", "min": 6, "max": 59}]}', 'sig1'),
  1, 'publication : version 1');
select is((select status::text from public.surveys where id = '40000000-0000-4000-8000-000000000040'), 'open',
  'publication : enquête ouverte');
select throws_ok(
  $$ update public.survey_versions set definition = '{}' where survey_id = '40000000-0000-4000-8000-000000000040' $$,
  '42501', null, 'version publiée : immuable');
select throws_ok(
  $$ delete from public.survey_versions where survey_id = '40000000-0000-4000-8000-000000000040' $$,
  '42501', null, 'version publiée : pas de suppression isolée');

select lives_ok(
  $$ select set_config('t.zoe_code', access_code, true), set_config('t.zoe', agent_id::text, true)
     from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Zoé') $$,
  'researcher : crée une enquêtrice');
select matches(current_setting('t.zoe_code'), '^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$',
  'code d''accès lisible, sans caractère ambigu');
select lives_ok(
  $$ select set_config('t.yann_code', access_code, true), set_config('t.yann', agent_id::text, true)
     from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Yann', 'supervisor') $$,
  'researcher : crée un superviseur');
select lives_ok(
  $$ insert into public.survey_assignments (org_id, survey_id, agent_id)
     values ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.zoe')::uuid) $$,
  'attribution de l''enquête à Zoé');
select throws_ok(
  $$ insert into public.survey_assignments (org_id, survey_id, agent_id)
     values ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.yann')::uuid) $$,
  '22023', null, 'un superviseur ne reçoit pas d''attribution');
select lives_ok(
  $$ insert into public.survey_supervisors (org_id, survey_id, agent_id)
     values ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.yann')::uuid);
     update public.survey_assignments set supervisor_id = current_setting('t.yann')::uuid
     where survey_id = '40000000-0000-4000-8000-000000000040' and agent_id = current_setting('t.zoe')::uuid $$,
  'Yann supervise Zoé dans cette enquête');
select throws_ok($$ select code_hash from public.field_agents $$, '42501', null, 'empreinte du code jamais lisible');
select throws_ok($$ select public_token from public.surveys $$, '42501', null, 'jeton public non lisible en direct');
reset role;

-- ---------------------------------------------------------------- Carol (viewer), Dave (extérieur)
set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.surveys), 1, 'viewer : voit l''enquête du projet');
select is((select count(*)::int from public.field_agents), 0, 'viewer : ne voit pas l''équipe de terrain');
select throws_ok(
  $$ select public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Intrus') $$,
  'P0002', null, 'viewer : ne crée pas d''enquêteur');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.surveys), 0, 'extérieur : aucune enquête visible');
select is((select count(*)::int from public.survey_versions), 0, 'extérieur : aucune version visible');
select throws_ok(
  $$ select public.publish_survey_version('40000000-0000-4000-8000-000000000040', '{"questions": [{"id": "x"}]}', 's') $$,
  'P0002', null, 'extérieur : ne publie pas');
reset role;

-- ---------------------------------------------------------------- Téléphone de Zoé
set local role authenticated;
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select count(*)::int from public.field_assigned_surveys()), 0, 'sans code : aucune enquête');
select is((select count(*)::int from public.claim_field_access('AAAA-BBBB-CCCC')), 0, 'mauvais code : refusé');
select is(
  (select display_name from public.claim_field_access(lower(replace(current_setting('t.zoe_code'), '-', ' ')))),
  'Zoé', 'bon code (minuscules, espaces) : accès ouvert');
select results_eq(
  $$ select title, latest_version from public.field_assigned_surveys() $$,
  $$ values ('Ménages'::text, 1) $$, 'enquêtes attribuées et dernière version');
select is((select count(*)::int from public.survey_versions), 1, 'lit la version publiée de son enquête');
select is((select count(*)::int from public.research_projects), 0, 'enquêtrice : aucun projet visible');
select is((select count(*)::int from public.organizations), 0, 'enquêtrice : aucune organisation visible');

select results_eq(
  $$ select r ->> 'status' from jsonb_array_elements(public.receive_submissions(jsonb_build_array(
       pg_temp.fiche('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 1, '{"age":24}'),
       pg_temp.fiche('50000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000040', 7, '{"age":30}'),
       pg_temp.fiche('50000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000040', 1, '{"age":999}')
         || '{"issues": []}'::jsonb
     ))) r $$,
  $$ values ('stored'), ('review'), ('stored') $$,
  'réception : stockée ; version inconnue → à vérifier ; hors bornes stockée (contrôle à l''import)');
select results_eq(
  $$ select r ->> 'status' from jsonb_array_elements(public.receive_submissions(jsonb_build_array(
       pg_temp.fiche('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 1, '{"age":24}'),
       pg_temp.fiche('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 1, '{"age":25}')
     ))) r $$,
  $$ values ('duplicate'), ('review') $$, 'renvoi identique : duplicate ; même id, contenu corrigé : révision à vérifier (ADR 0030)');
select is(
  public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000040', 1, '{"age":24}')
      || '{"checksum": "0000000000000000000000000000000000000000000000000000000000000000"}'::jsonb)) -> 0 ->> 'reason',
  'checksum', 'empreinte fausse : refusée (la fiche reste sur le téléphone)');
select is(
  public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000040', 1, '{"age":24}')
      || '{"checksum": "0000000000000000000000000000000000000000000000000000000000000000"}'::jsonb)) -> 0 ->> 'id',
  '50000000-0000-4000-8000-000000000004', 'refus : l''accusé porte l''identifiant de la fiche');
select is(
  public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000005', '40000000-0000-4000-8000-000000000040', 1, '{"age":20}')
      || '{"issues": [{"question": "age", "issue": "forged"}]}'::jsonb)) -> 0 ->> 'status',
  'stored', 'problèmes envoyés par le téléphone : gardés à titre indicatif, sans effet sur le statut');
select is(
  public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000006', '99999999-0000-4000-8000-000000000099', 1, '{}'))) -> 0 ->> 'reason',
  'unknown_survey', 'enquête inconnue : refusée');
select is(
  public.receive_submissions(jsonb_build_array('{"payload": "pas du json", "checksum": "abc"}'::jsonb)) -> 0 ->> 'status',
  'rejected', 'fiche illisible : refusée sans faire échouer le lot');
select is((select count(*)::int from public.submissions), 0, 'enquêtrice : ne relit aucune fiche, pas même les siennes');
reset role;

-- ---------------------------------------------------------------- Yann (superviseur de terrain)
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select role::text from public.claim_field_access(current_setting('t.yann_code'))), 'supervisor',
  'superviseur : accès par code');
select is((select submissions::int from public.field_my_teams() where enumerator_name = 'Zoé'), 4,
  'superviseur : nombre de fiches de son enquêteur');
select is((select count(*)::int from public.field_assigned_surveys()), 0, 'superviseur : aucune saisie attribuée');
select is(
  public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000007', '40000000-0000-4000-8000-000000000040', 1, '{"age":20}'))) -> 0 ->> 'status',
  'review', 'superviseur du projet sans attribution : fiche gardée, à vérifier');
reset role;

-- ---------------------------------------------------------------- lecture par le labo
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.submissions), 5, 'analyst : lit les fiches du projet');
select results_eq(
  $$ select status::text from public.submissions order by seq $$,
  $$ values ('review'), ('review'), ('received'), ('received'), ('review') $$,
  'statuts fixés par la base, ordre de réception conservé');
select is((select count(*)::int from public.submissions where seq > 3), 2, 'import incrémental par seq');
select throws_ok($$ update public.submissions set status = 'received' $$, '42501', null, 'fiches jamais modifiées');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.submissions), 0, 'viewer : aucune fiche brute');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.submissions), 0, 'extérieur : aucune fiche');
reset role;

-- ---------------------------------------------------------------- retrait d'accès
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ select public.revoke_field_agent(current_setting('t.zoe')::uuid) $$, 'researcher : retire l''accès de Zoé');
delete from public.surveys where id = '40000000-0000-4000-8000-000000000040';
select is((select count(*)::int from public.surveys), 1, 'researcher : ne supprime pas une enquête (réservé aux admins)');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is((select count(*)::int from public.field_assigned_surveys()), 0, 'accès retiré : plus aucune enquête');
select is(
  public.receive_submissions(jsonb_build_array(
    pg_temp.fiche('50000000-0000-4000-8000-000000000008', '40000000-0000-4000-8000-000000000040', 1, '{"age":20}'))) -> 0 ->> 'reason',
  'not_assigned', 'accès retiré : envoi refusé, la fiche reste sur le téléphone');
select is((select count(*)::int from public.claim_field_access(current_setting('t.zoe_code'))), 0,
  'accès retiré : l''ancien code ne marche plus');
reset role;

-- ---------------------------------------------------------------- limite d'essais
set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select public.claim_field_access('ZZZZ-ZZZZ-ZZZ' || n) from generate_series(1, 8) n;
select throws_ok($$ select public.claim_field_access(current_setting('t.yann_code')) $$, '54000', null,
  '8 échecs : même le bon code est refusé pendant un quart d''heure');
reset role;

-- ---------------------------------------------------------------- lien public
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select public.set_survey_public_access('40000000-0000-4000-8000-000000000040', true) $$,
  '22023', null, 'lien public : plafond obligatoire');
select matches(
  public.set_survey_public_access('40000000-0000-4000-8000-000000000040', true, 2),
  '^[0-9a-f]{32}$', 'lien public : jeton de 128 bits');
reset role;
select set_config('t.token', (select public_token from public.surveys where id = '40000000-0000-4000-8000-000000000040'), true);

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select version from public.public_survey(current_setting('t.token'))), 1, 'répondant : lit la dernière version');
select is((select count(*)::int from public.public_survey('00000000000000000000000000000000')), 0, 'jeton inconnu : rien');
select is((select count(*)::int from public.surveys), 0, 'répondant : aucune enquête en lecture directe');
select results_eq(
  $$ select r ->> 'status' from jsonb_array_elements(public.submit_public(current_setting('t.token'), jsonb_build_array(
       pg_temp.fiche('60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 1, '{"age":10}'),
       pg_temp.fiche('60000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000040', 1, '{"age":11}'),
       pg_temp.fiche('60000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000040', 1, '{"age":12}')
     ))) r $$,
  $$ values ('stored'), ('stored'), ('rejected') $$, 'lien public : plafond de 2 fiches respecté');
select is(
  public.submit_public(current_setting('t.token'), jsonb_build_array(
    pg_temp.fiche('60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', 1, '{"age":10}'))) -> 0 ->> 'reason',
  'quota_reached', 'plafond atteint : même un renvoi est refusé (reste sur le téléphone)');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.set_survey_public_access('40000000-0000-4000-8000-000000000040', false), null, 'lien public désactivé');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select throws_ok(
  $$ select public.submit_public(current_setting('t.token'), '[]'::jsonb) $$,
  'P0002', null, 'lien désactivé : plus aucun envoi');
select is((select count(*)::int from public.public_survey(current_setting('t.token'))), 0, 'lien désactivé : questionnaire fermé');
reset role;

-- ---------------------------------------------------------------- anon, fonctions internes
set local role anon;
select throws_ok($$ select public.receive_submissions('[]') $$, '42501', null, 'anon : aucune fonction de collecte');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$ select public.ingest_submission('{}', 'member', null, '40000000-0000-4000-8000-000000000040') $$,
  '42501', null, 'fonction interne ingest_submission non appelable');
reset role;

select is((select count(*)::int from public.audit_logs where action like 'survey.%' or action like 'field_agent.%'), 6,
  'audit : publication, équipe de terrain et lien public journalisés');

select * from finish();
rollback;
