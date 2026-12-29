-- Mode grand volume (migration 20270104090000, ADR 0031) : synthèse des fiches tenue à
-- jour, lectures réécrites dessus, signal temps réel regroupé, compression.
-- Acteurs : Bob (owner), Erin (analyst), Zoé (autre organisation) ; Ali et Ben (téléphones).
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
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-volume'),
  ('10000000-0000-4000-8000-000000000011', 'team', 'Autre', 'autre-volume');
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
-- La synthèse comparée aux fiches elles-mêmes.
create function pg_temp.drift() returns bigint language sql as $$
  select count(*) from (
    select survey_id, agent_id, source, (received_at at time zone 'UTC')::date d, count(*) n,
           count(*) filter (where status = 'review') r, count(*) filter (where revision > 1) v
    from public.submissions group by 1, 2, 3, 4
  ) a full join (select * from public.submission_stats where received > 0) b
    on b.survey_id = a.survey_id and b.agent_id is not distinct from a.agent_id and b.source = a.source and b.day = a.d
  where a.n is distinct from b.received or a.r is distinct from b.review or a.v is distinct from b.revised;
$$;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.publish_survey_version('40000000-0000-4000-8000-000000000040', '{"questions": [{"id": "q1", "name": "taille", "type": "integer", "label": "Taille"}]}', 's1');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben_code', access_code, true), set_config('t.ben', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
\o
reset role;
insert into public.survey_assignments (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ali')::uuid),
  ('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', current_setting('t.ben')::uuid);

-- ---------------------------------------------------------------- réception : la synthèse suit
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ali_code'))), 'Ali', 'Ali : connecté');
select is(public.receive_submissions(jsonb_build_array(
  pg_temp.fiche('50000000-0000-4000-8000-000000000001', '{"taille":4}'),
  pg_temp.fiche('50000000-0000-4000-8000-000000000002', '{"taille":5}'),
  pg_temp.fiche('50000000-0000-4000-8000-000000000003', '{"taille":6}'))) -> 2 ->> 'status', 'stored', 'Ali : un lot de 3 fiches');
select is(pg_temp.send('50000000-0000-4000-8000-000000000001', '{"taille":4}') ->> 'status', 'duplicate', 'renvoi identique : rien de compté');
select is(pg_temp.send('50000000-0000-4000-8000-000000000002', '{"taille":9}') ->> 'status', 'review', 'renvoi corrigé');
select results_eq($$ select received::int from public.field_assigned_surveys() $$, $$ values (3) $$,
  'téléphone : fiches reçues lues sur la synthèse (une correction ne compte pas)');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ben_code'))), 'Ben', 'Ben : connecté');
select is(pg_temp.send('50000000-0000-4000-8000-000000000004', '{"taille":2}') ->> 'status', 'stored', 'Ben : une fiche');
select is((select count(*)::int from public.submission_stats), 0, 'téléphone : ne lit pas la synthèse');
reset role;

select is(pg_temp.drift(), 0::bigint, 'synthèse identique aux fiches (réception, doublon, correction)');
select results_eq(
  $$ select received, review, revised from public.submission_stats where agent_id = current_setting('t.ali')::uuid $$,
  $$ values (3, 1, 1) $$, 'Ali : 3 reçues, 1 à vérifier, 1 corrigée');

-- Suppression (nettoyage par l'équipe) : retirée de la synthèse.
delete from public.submissions where id = '50000000-0000-4000-8000-000000000004';
select is(pg_temp.drift(), 0::bigint, 'suppression : synthèse à jour');

-- ---------------------------------------------------------------- lecture par le chercheur
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is(public.survey_submission_summary('40000000-0000-4000-8000-000000000040') -> 'total', '3'::jsonb, 'analyste : total de l''enquête');
select is(public.survey_submission_summary('40000000-0000-4000-8000-000000000040') -> 'review', '1'::jsonb, 'analyste : à vérifier');
select is(jsonb_array_length(public.survey_submission_summary('40000000-0000-4000-8000-000000000040') -> 'by_agent'), 1, 'par enquêteur (Ben n''a plus de fiche)');
select is(jsonb_array_length(public.survey_submission_summary('40000000-0000-4000-8000-000000000040') -> 'by_day'), 1, 'par jour');
select is(public.survey_submission_summary('40000000-0000-4000-8000-000000000040') -> 'agents', '1'::jsonb, 'personnes de terrain ayant envoyé');
select results_eq($$ select received::int, review::int from public.project_submission_counts('20000000-0000-4000-8000-000000000020') $$,
  $$ values (3, 1) $$, 'nombre de fiches par enquête du projet');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select is(public.survey_submission_summary('40000000-0000-4000-8000-000000000040') -> 'total', '0'::jsonb, 'autre organisation : rien');
select is((select count(*)::int from public.submission_stats), 0, 'autre organisation : synthèse invisible');
select throws_ok($$ insert into public.submission_stats (survey_id, org_id, project_id, source, day)
  values ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'member', current_date) $$,
  '42501', null, 'synthèse : jamais écrite à la main');
select throws_ok($$ select public.org_submissions_since('10000000-0000-4000-8000-000000000010', current_date) $$,
  '42501', null, 'compteur interne : non appelable');
reset role;

-- ---------------------------------------------------------------- tableaux de bord sur la synthèse
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'quality' -> 'submissions', '3'::jsonb, 'tableau de bord : fiches de la période');
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'quality' -> 'not_imported', '3'::jsonb, 'tableau de bord : pas encore importées');
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'usage' -> 'submissions_month' -> 'used', '3'::jsonb, 'consommation du mois');
select is((select sum((d ->> 'submissions')::int) from jsonb_array_elements(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'series') d), 3::bigint,
  'série quotidienne');
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'surveys' -> 0 -> 'submissions', '3'::jsonb, 'avancement de l''enquête');
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'agents_total' -> 'active', '1'::jsonb, 'agents actifs sur la période');
select is((select (a ->> 'submissions')::int from jsonb_array_elements(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'agents') a
           where a ->> 'name' = 'Ali'), 3, 'Ali : 3 fiches sur la période');
select lives_ok($$ select * from public.org_alerts('10000000-0000-4000-8000-000000000010') $$, 'alertes : lues sur la synthèse');
select results_eq($$ select agent_id, submissions::int from public.survey_team_progress('40000000-0000-4000-8000-000000000040') $$,
  $$ values (current_setting('t.ali')::uuid, 3) $$, 'onglet Équipes : fiches par enquêteur');
reset role;

-- Après un import : seules les fiches suivantes restent à importer.
select is(public.survey_not_imported('40000000-0000-4000-8000-000000000040', null), 3::bigint, 'jamais importée : toutes');
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.mark_survey_imported('40000000-0000-4000-8000-000000000040', '50000000-0000-4000-8000-000000000003') $$, '42501', null, 'analyste : ne marque pas un import');
select is((select count(*)::int from public.org_surveys_to_import('10000000-0000-4000-8000-000000000010')), 0, 'analyste : pas de liste à importer');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select throws_ok($$ select public.mark_survey_imported('40000000-0000-4000-8000-000000000040', '50000000-0000-4000-8000-000000000003') $$, '42501', null, 'autre organisation : refus');
select is((select count(*)::int from public.org_surveys_to_import('10000000-0000-4000-8000-000000000010')), 0, 'autre organisation : liste vide');
select throws_ok($$ select * from public.survey_import_marks $$, '42501', null, 'repères : table fermée');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select results_eq($$ select title, project, not_imported::int from public.org_surveys_to_import('10000000-0000-4000-8000-000000000010') $$, $$ values ('Ménages', 'Recensement', 3) $$, 'à importer : 3 fiches');
select lives_ok($$ select public.mark_survey_imported('40000000-0000-4000-8000-000000000040', (select id from public.submissions where survey_id = '40000000-0000-4000-8000-000000000040' order by seq offset 1 limit 1)) $$, 'import jusqu''à la 2e fiche');
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'quality' -> 'not_imported', '1'::jsonb, 'fiche arrivée après l''import : à importer');
select lives_ok($$ select public.mark_survey_imported('40000000-0000-4000-8000-000000000040', (select id from public.submissions where survey_id = '40000000-0000-4000-8000-000000000040' order by seq desc limit 1)) $$, 'import complet');
select lives_ok($$ select public.mark_survey_imported('40000000-0000-4000-8000-000000000040', (select id from public.submissions where survey_id = '40000000-0000-4000-8000-000000000040' order by seq limit 1)) $$, 'repère plus ancien : ignoré');
select is(public.org_dashboard('10000000-0000-4000-8000-000000000010') -> 'quality' -> 'not_imported', '0'::jsonb, 'tout importé : compteur à zéro');
select is((select count(*)::int from public.org_surveys_to_import('10000000-0000-4000-8000-000000000010')), 0, 'tout importé : liste vide');
reset role;

-- ---------------------------------------------------------------- signal regroupé
select ok(public.collect_signal_due('20000000-0000-4000-8000-000000000099'), '1er signal du projet : envoyé');
select ok(not public.collect_signal_due('20000000-0000-4000-8000-000000000099'), 'signal suivant dans les 3 s : regroupé');
update public.collect_signal_gate set last_at = now() - interval '4 seconds' where project_id = '20000000-0000-4000-8000-000000000099';
select ok(public.collect_signal_due('20000000-0000-4000-8000-000000000099'), 'après 3 s : nouveau signal');

-- ---------------------------------------------------------------- stockage
select is((select attcompression::text from pg_attribute where attrelid = 'public.submissions'::regclass and attname = 'payload'), 'l',
  'texte des fiches compressé (lz4)');
select ok(exists (select 1 from pg_indexes where indexname = 'submissions_survey_agent_seq_idx'), 'index : fiches par enquêteur');

select * from finish();
rollback;
