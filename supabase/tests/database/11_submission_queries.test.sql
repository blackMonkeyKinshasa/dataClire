-- Demandes de correction : signalement par qui lit les fiches, correction par
-- l'enquêteur de la fiche ou par un autre (choix de researcher et plus), validation.
-- Acteurs : Alice (owner), Eve (analyst), Carol (viewer), Dave (autre labo),
-- Zoé et Moïse (enquêteurs, sessions anonymes de téléphone).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false),
  ('e0000000-0000-4000-8000-000000000005', 'eve@example.org', false),
  ('f1000000-0000-4000-8000-000000000001', null, true),
  ('f2000000-0000-4000-8000-000000000002', null, true);
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo'),
  ('11000000-0000-4000-8000-000000000011', 'team', 'Autre labo', 'autre');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('11000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000004', 'owner');
insert into public.research_projects (id, org_id, name, restricted, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', false,
   'a0000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Autre projet', false,
   'a0000000-0000-4000-8000-000000000001');

create function pg_temp.fiche(p_id text, p_survey text, p_answers text)
returns jsonb language sql as $$
  select jsonb_build_object('payload', p, 'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex'), 'issues', '[]'::jsonb)
  from (select '{"answers":' || p_answers || ',"completedAt":"2026-12-16T10:05:00.000Z","id":"' || p_id
          || '","startedAt":"2026-12-16T10:00:00.000Z","surveyId":"' || p_survey || '","version":1}' as p) x;
$$;
grant execute on function pg_temp.fiche(text, text, text) to authenticated;

-- ---------------------------------------------------------------- Alice prépare
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
insert into public.surveys (id, org_id, project_id, title)
  values ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010',
          '20000000-0000-4000-8000-000000000020', 'Ménages');
select public.publish_survey_version('40000000-0000-4000-8000-000000000040',
  '{"questions": [{"id": "q1", "name": "age", "type": "integer", "label": "Âge"},
                  {"id": "q2", "name": "poids", "type": "decimal", "label": "Poids"}]}', 's');
select set_config('t.zoe_code', access_code, true), set_config('t.zoe', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Zoé');
select set_config('t.moise_code', access_code, true), set_config('t.moise', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Moïse');
select set_config('t.autre', agent_id::text, true)
  from public.create_field_agent('21000000-0000-4000-8000-000000000021', 'Ailleurs');
insert into public.survey_assignments (org_id, survey_id, agent_id)
  values ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.zoe')::uuid);

-- Zoé envoie deux fiches.
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select public.claim_field_access(current_setting('t.zoe_code'));
select public.receive_submissions(jsonb_build_array(
  pg_temp.fiche('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000040', '{"age":240,"poids":12.5}'),
  pg_temp.fiche('50000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000040', '{"age":30,"poids":9.1}')));
select is(public.field_open_queries(), '[]'::jsonb, 'aucune demande au départ');
select throws_ok(
  $$ select public.create_submission_query('50000000-0000-4000-8000-000000000001', '{age}', 'Âge ?') $$,
  'P0002', null, 'enquêtrice : ne signale pas');
select is((select count(*)::int from public.submission_queries), 0, 'enquêtrice : aucune lecture directe');

-- ---------------------------------------------------------------- Eve (analyst) signale
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok(
  $$ select public.create_submission_query('50000000-0000-4000-8000-000000000001', '{taille}', 'Taille ?') $$,
  '22023', null, 'question inconnue : refusée');
select throws_ok(
  $$ select public.create_submission_query('50000000-0000-4000-8000-000000000001', '{age}', '   ') $$,
  '22023', null, 'message obligatoire');
select throws_ok(
  format($$ select public.create_submission_query('50000000-0000-4000-8000-000000000001', '{age}', 'Âge ?', %L) $$,
         current_setting('t.moise')),
  '42501', null, 'analyst : ne choisit pas un autre enquêteur');
select lives_ok(
  $$ select set_config('t.q1', public.create_submission_query('50000000-0000-4000-8000-000000000001',
       '{age, age}', '240 mois : vérifier l''âge')::text, true) $$,
  'analyst : signale, la demande part chez Zoé');
select is((select agent_id::text from public.submission_queries where id = current_setting('t.q1')::uuid),
  current_setting('t.zoe'), 'enquêteur de la fiche par défaut');
select is((select fields from public.submission_queries where id = current_setting('t.q1')::uuid),
  '{age}'::text[], 'questions dédoublonnées');
select throws_ok(
  $$ select public.create_submission_query('50000000-0000-4000-8000-000000000001', '{poids}', 'Poids ?') $$,
  '22023', null, 'une seule demande en cours par fiche');
select throws_ok(
  format($$ select public.update_submission_query(%L, 'reassign', %L) $$, current_setting('t.q1'), current_setting('t.moise')),
  '42501', null, 'analyst : ne réattribue pas');

-- Carol (viewer) et Dave (autre labo) ne voient rien.
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.submission_queries), 0, 'viewer : ne voit pas les demandes');
select throws_ok(
  $$ select public.create_submission_query('50000000-0000-4000-8000-000000000002', '{age}', 'Âge ?') $$,
  'P0002', null, 'viewer : ne signale pas');
set local request.jwt.claims to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.submission_queries), 0, 'autre labo : rien');

-- ---------------------------------------------------------------- Zoé voit et répond
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is(jsonb_array_length(public.field_open_queries()), 1, 'Zoé : une demande');
select is(public.field_open_queries() -> 0 -> 'answers', '{"age": 240, "poids": 12.5}'::jsonb,
  'réponses de la fiche jointes');
select is(jsonb_array_length(public.field_open_queries() -> 0 -> 'questions'), 2, 'questionnaire joint');
select throws_ok(
  format($$ select public.answer_submission_query(%L, '{"poids": 13}') $$, current_setting('t.q1')),
  '22023', null, 'seules les questions signalées se corrigent');
select throws_ok(
  format($$ select public.answer_submission_query(%L, '{}', '  ') $$, current_setting('t.q1')),
  '22023', null, 'réponse vide refusée');
select is(public.answer_submission_query(current_setting('t.q1')::uuid, '{"age": 24}', 'faute de frappe'),
  'answered', 'Zoé corrige 240 → 24');
select is(public.answer_submission_query(current_setting('t.q1')::uuid, '{"age": 24}', 'faute de frappe'),
  'answered', 'renvoi après coupure : sans effet');
select is(public.field_open_queries(), '[]'::jsonb, 'plus rien à traiter');

-- ---------------------------------------------------------------- Alice valide
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select results_eq(
  $$ select status::text, corrections, response_note from public.submission_queries $$,
  $$ values ('answered'::text, '{"age": 24}'::jsonb, 'faute de frappe'::text) $$, 'réponse visible');
select is(public.update_submission_query(current_setting('t.q1')::uuid, 'accept'), 'accepted'::public.query_status, 'validée');
select is((select answers from public.submissions where id = '50000000-0000-4000-8000-000000000001'),
  '{"age": 240, "poids": 12.5}'::jsonb, 'la fiche reçue n''est jamais modifiée');
select throws_ok(
  format($$ select public.update_submission_query(%L, 'accept') $$, current_setting('t.q1')),
  '22023', null, 'pas de double validation');

-- Nouvelle demande sur la même fiche, confiée à Moïse (Zoé indisponible).
select throws_ok(
  format($$ select public.create_submission_query('50000000-0000-4000-8000-000000000001', '{poids}', 'Poids ?', %L) $$,
         current_setting('t.autre')),
  '22023', null, 'enquêteur d''un autre projet : refusé');
select lives_ok(
  $$ select set_config('t.q2', public.create_submission_query('50000000-0000-4000-8000-000000000001', '{poids}',
       'Peser à nouveau')::text, true) $$,
  'nouvelle demande après validation');
select is(public.update_submission_query(current_setting('t.q2')::uuid, 'reassign', current_setting('t.moise')::uuid,
  'Zoé en congé : repasser au ménage'), 'open'::public.query_status, 'confiée à Moïse');

set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select is(public.field_open_queries(), '[]'::jsonb, 'Zoé ne la voit plus');
select is(public.answer_submission_query(current_setting('t.q2')::uuid, '{"poids": 12}'), 'closed',
  'Zoé : réponse tardive ignorée');

set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select public.claim_field_access(current_setting('t.moise_code'));
select is(public.field_open_queries() -> 0 ->> 'message', 'Zoé en congé : repasser au ménage', 'Moïse la reçoit');
select is(public.field_open_queries() -> 0 -> 'answers', '{"age": 24, "poids": 12.5}'::jsonb,
  'avec les corrections déjà validées');
select is(public.field_open_queries() -> 0 ->> 'enteredBy', 'Zoé', 'et le nom de qui a saisi la fiche');
select is(public.answer_submission_query(current_setting('t.q2')::uuid, '{"poids": 12.8}'), 'answered', 'Moïse corrige');

-- Alice redemande, puis valide.
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(public.update_submission_query(current_setting('t.q2')::uuid, 'reopen', null, 'Deux pesées, svp'),
  'open'::public.query_status, 'redemandée');
select results_eq(
  $$ select status::text, corrections, message from public.submission_queries where id = current_setting('t.q2')::uuid $$,
  $$ values ('open'::text, '{}'::jsonb, 'Deux pesées, svp'::text) $$, 'réponse effacée, nouveau message');
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(public.answer_submission_query(current_setting('t.q2')::uuid, '{"poids": 12.7}', 'moyenne de deux pesées'),
  'answered', 'Moïse répond de nouveau');
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(public.update_submission_query(current_setting('t.q2')::uuid, 'accept'), 'accepted'::public.query_status, 'validée');
reset role;
select is(public.submission_current_answers('50000000-0000-4000-8000-000000000001'),
  '{"age": 24, "poids": 12.7}'::jsonb, 'valeurs en vigueur : corrections validées, dans l''ordre');

-- Annulation et enquêteur retiré.
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select lives_ok(
  $$ select set_config('t.q3', public.create_submission_query('50000000-0000-4000-8000-000000000002', '{age}',
       'Âge ?')::text, true) $$, 'analyst : signale');
select is(public.update_submission_query(current_setting('t.q3')::uuid, 'cancel'), 'cancelled'::public.query_status,
  'son auteur peut l''annuler');
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select public.revoke_field_agent(current_setting('t.moise')::uuid);
select throws_ok(
  format($$ select public.create_submission_query('50000000-0000-4000-8000-000000000002', '{age}', 'Âge ?', %L) $$,
         current_setting('t.moise')),
  '22023', null, 'enquêteur retiré : ne reçoit plus de demande');
reset role;

-- Droits : rien pour anon, fonctions internes fermées.
select ok(not has_function_privilege('anon', 'public.field_open_queries()', 'execute'), 'anon : rien');
select ok(not has_function_privilege('authenticated', 'public.submission_current_answers(uuid)', 'execute'),
  'fonction interne fermée');
select is((select count(*)::int from realtime.messages where topic = 'collect:20000000-0000-4000-8000-000000000020'
             and payload ->> 'table' = 'submission_queries') > 0, true, 'écran du chercheur prévenu');

select * from finish();
rollback;
