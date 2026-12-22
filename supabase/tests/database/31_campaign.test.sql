-- Conduite de campagne (migration 20270106090000, ADR 0033) : limite d'envoi par
-- enquêteur (200 fiches par minute), refus en bloc en 429, rien de compté pour un lot
-- refusé ; une autre personne de terrain n'est pas touchée.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false),
  ('f2000000-0000-4000-8000-000000000002', null, true),
  ('f3000000-0000-4000-8000-000000000003', null, true);
insert into public.organizations (id, kind, name, slug) values ('10000000-0000-4000-8000-000000000010', 'team', 'INS', 'ins-campaign');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Recensement', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002');

-- Lot de n fiches valides (identifiants tirés au hasard).
create function pg_temp.batch(n integer) returns jsonb language sql volatile as $$
  select jsonb_agg(jsonb_build_object('payload', p, 'checksum', encode(sha256(convert_to(p, 'UTF8')), 'hex')))
  from (select '{"answers":{"chef":"x"},"completedAt":"2026-12-14T10:05:00.000Z","id":"' || gen_random_uuid()
               || '","startedAt":"2026-12-14T10:00:00.000Z","surveyId":"40000000-0000-4000-8000-000000000040","version":1}' as p
        from generate_series(1, n)) x;
$$;
grant execute on function pg_temp.batch(integer) to authenticated;

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select public.publish_survey_version('40000000-0000-4000-8000-000000000040',
  '{"questions": [{"id": "q1", "name": "chef", "type": "text", "label": "Chef de ménage"}]}', 's1');
select set_config('t.ali_code', access_code, true), set_config('t.ali', agent_id::text, true)
  from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben_code', access_code, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ben');
\o
reset role;
insert into public.survey_assignments (org_id, survey_id, agent_id)
select '10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000040', id from public.field_agents
where project_id = '20000000-0000-4000-8000-000000000020';

select is(public.field_send_limit(), 200, 'limite : 200 fiches par minute et par personne de terrain');

set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ali_code'))), 'Ali', 'Ali : connecté');
select is((select count(*)::int from jsonb_array_elements(public.receive_submissions(pg_temp.batch(50))) a where a ->> 'status' = 'stored'), 50, 'lot 1 : 50 fiches');
select is((select count(*)::int from jsonb_array_elements(public.receive_submissions(pg_temp.batch(50))) a where a ->> 'status' = 'stored'), 50, 'lot 2');
select is((select count(*)::int from jsonb_array_elements(public.receive_submissions(pg_temp.batch(50))) a where a ->> 'status' = 'stored'), 50, 'lot 3');
select is((select count(*)::int from jsonb_array_elements(public.receive_submissions(pg_temp.batch(50))) a where a ->> 'status' = 'stored'), 50, 'lot 4 : 200 en une minute');
select throws_ok($$ select public.receive_submissions(pg_temp.batch(1)) $$, 'PT429', null, '201e fiche dans la minute : occupé (429)');
reset role;
select is((select count(*)::int from public.submissions
  where survey_id = '40000000-0000-4000-8000-000000000040'), 200, 'lot refusé : rien d''enregistré');
select is((select send_window_count from public.field_agents where id = current_setting('t.ali')::uuid), 200, 'lot refusé : pas compté');
select ok((select last_seen_at > now() - interval '1 minute' from public.field_agents where id = current_setting('t.ali')::uuid), 'dernière activité notée');

set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((select display_name from public.claim_field_access(current_setting('t.ben_code'))), 'Ben', 'Ben : connecté');
select is(public.receive_submissions(pg_temp.batch(1)) -> 0 ->> 'status', 'stored', 'Ben (même adresse, autre enquêteur) : pas touché');
reset role;

-- Une minute plus tard : nouvelle fenêtre.
update public.field_agents set send_window_start = now() - interval '61 seconds' where id = current_setting('t.ali')::uuid;
set local role authenticated;
set local request.jwt.claims to '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated", "is_anonymous": true}';
select is(public.receive_submissions(pg_temp.batch(1)) -> 0 ->> 'status', 'stored', 'fenêtre suivante : Ali renvoie');
select throws_ok($$ select public.field_send_admit(current_setting('t.ali')::uuid, 1) $$, '42501', null, 'compteur interne : pas appelable');
reset role;
select is((select send_window_count from public.field_agents where id = current_setting('t.ali')::uuid), 1, 'fenêtre remise à zéro');

-- Chercheur : pas de limite par minute (import de sauvegarde).
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from jsonb_array_elements(public.receive_submissions(pg_temp.batch(50))) a where a ->> 'status' = 'stored'), 50, 'chercheur : lot accepté');
reset role;

-- Synthèse : droit vérifié une fois ; une personne sans droit ne voit rien.
select ok(public.survey_submission_summary('40000000-0000-4000-8000-000000000040'::uuid) is not null, 'chercheur : synthèse lue');
select ok((select count(*) from public.project_submission_counts((select project_id from public.surveys where id = '40000000-0000-4000-8000-000000000040'::uuid))) >= 1, 'chercheur : comptes du projet');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated", "is_anonymous": true}';
select is((public.survey_submission_summary('40000000-0000-4000-8000-000000000040'::uuid) ->> 'total')::int, 0, 'personne de terrain : synthèse vide');
select is((select count(*)::int from public.project_submission_counts((select project_id from public.surveys where id = '40000000-0000-4000-8000-000000000040'::uuid))), 0, 'personne de terrain : pas de comptes');
reset role;

select * from finish();
rollback;
