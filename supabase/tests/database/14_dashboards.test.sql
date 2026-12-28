-- Tableaux de bord (ADR 0015) : sections selon le rôle, chiffres, jours actifs, plateforme.
-- Acteurs : Alice (owner), Rémi (researcher), Ana (analyst), Carol (viewer), Dave (autre labo),
-- Sam (superadmin DataClira), Olga (observer DataClira), un agent de terrain (session anonyme).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, last_sign_in_at) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false, now()),
  ('b0000000-0000-4000-8000-000000000002', 'remi@example.org', false, now()),
  ('e0000000-0000-4000-8000-000000000005', 'ana@example.org', false, now()),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.org', false, null),
  ('d0000000-0000-4000-8000-000000000004', 'dave@example.org', false, now()),
  ('5a000000-0000-4000-8000-000000000001', 'sam@dataclira.org', false, now()),
  ('0a000000-0000-4000-8000-000000000002', 'olga@dataclira.org', false, now()),
  ('f1000000-0000-4000-8000-000000000001', null, true, now());
insert into public.platform_admins (user_id, role) values
  ('5a000000-0000-4000-8000-000000000001', 'superadmin'),
  ('0a000000-0000-4000-8000-000000000002', 'observer');

insert into public.organizations (id, kind, name, slug, plan) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo', 'team'),
  ('11000000-0000-4000-8000-000000000011', 'team', 'Autre', 'autre', 'free');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('10000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000003', 'viewer'),
  ('11000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000004', 'owner');
insert into public.research_projects (id, org_id, name, restricted) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', false),
  ('21000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Confidentiel', true);
insert into public.surveys (id, org_id, project_id, title, status) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open'),
  ('41000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'Secret', 'open');
insert into public.field_agents (id, org_id, project_id, display_name) values
  ('60000000-0000-4000-8000-000000000060', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Zoé'),
  ('61000000-0000-4000-8000-000000000061', '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'Caché');

-- 12 fiches de Zoé (10 min, sauf 2 de 2 min, 1 à vérifier), 3 fiches dans le projet restreint.
insert into public.submissions (id, org_id, project_id, survey_id, version, source, agent_id, checksum, payload, answers,
                                started_at, completed_at, received_at, status)
select gen_random_uuid(), '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020',
       '40000000-0000-4000-8000-000000000040', 1, 'agent', '60000000-0000-4000-8000-000000000060', repeat('a', 64), '{}', '{}',
       now() - interval '1 day' - make_interval(mins => case when i <= 2 then 2 else 10 end),
       now() - interval '1 day', now() - interval '1 day' + make_interval(secs => i),
       case when i = 3 then 'review' else 'received' end::public.submission_status
from generate_series(1, 12) i;
insert into public.submissions (id, org_id, project_id, survey_id, version, source, agent_id, checksum, payload, answers, status)
select gen_random_uuid(), '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021',
       '41000000-0000-4000-8000-000000000041', 1, 'agent', '61000000-0000-4000-8000-000000000061', repeat('b', 64), '{}', '{}', 'received'
from generate_series(1, 3);
insert into public.organization_invitations (org_id, email, role) values
  ('10000000-0000-4000-8000-000000000010', 'nouveau@example.org', 'analyst');
insert into public.user_activity_days (user_id, day) values
  ('b0000000-0000-4000-8000-000000000002', current_date - 1),
  ('b0000000-0000-4000-8000-000000000002', current_date - 40);
-- La tâche pg_cron « dataclira-db-health » ajoute un contrôle toutes les 5 minutes : table
-- verrouillée et vidée le temps du test (tout est annulé à la fin), sinon le calcul de
-- disponibilité dépend de l'heure de passage.
lock table public.health_checks in share row exclusive mode;
delete from public.health_checks;
insert into public.health_checks (component, status, latency_ms) values
  ('database', 'ok', 10), ('database', 'ok', 20), ('database', 'down', null), ('database', 'ok', 15);

-- ---------------------------------------------------------------- jours actifs
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok($$ select public.record_activity() $$, 'record_activity : jour actif enregistré');
select lives_ok($$ select public.record_activity() $$, 'record_activity : deuxième appel du jour sans erreur');
select throws_ok($$ select count(*) from public.user_activity_days $$, '42501', null, 'jours actifs : pas de lecture directe');
set local request.jwt.claims to '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated", "is_anonymous": true}';
select lives_ok($$ select public.record_activity() $$, 'session anonyme : ignorée sans erreur');
reset role;
select is((select count(*)::int from public.user_activity_days where user_id = 'a0000000-0000-4000-8000-000000000001'), 1,
  'un seul jour actif par personne et par jour');
select is((select count(*)::int from public.user_activity_days where user_id = 'f1000000-0000-4000-8000-000000000001'), 0,
  'pas de jour actif pour les sessions anonymes');

-- ---------------------------------------------------------------- owner
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select set_config('t.dash', public.org_dashboard('10000000-0000-4000-8000-000000000010', 30)::text, true);
select is(current_setting('t.dash')::jsonb ->> 'role', 'owner', 'owner : rôle renvoyé');
select is(jsonb_array_length(current_setting('t.dash')::jsonb -> 'series'), 60, 'série : un point par jour, période précédente comprise');
select is((current_setting('t.dash')::jsonb -> 'quality' ->> 'submissions')::int, 15, 'owner : toutes les fiches, projet restreint compris');
select is((current_setting('t.dash')::jsonb -> 'team' ->> 'members')::int, 4, 'owner : équipe');
select is((current_setting('t.dash')::jsonb -> 'team' ->> 'active_30d')::int, 2, 'owner : actifs sur 30 jours (Alice et Rémi)');
select is(jsonb_array_length(current_setting('t.dash')::jsonb -> 'team' -> 'invitations'), 1, 'owner : invitations en attente');
select is((current_setting('t.dash')::jsonb -> 'usage' -> 'submissions_month' ->> 'limit')::bigint, 1000000::bigint, 'owner : quota de l''offre');
select ok(current_setting('t.dash')::jsonb ? 'agents', 'owner : section terrain');
select is((select (a ->> 'too_short')::int from jsonb_array_elements(current_setting('t.dash')::jsonb -> 'agents') a
           where a ->> 'name' = 'Zoé'), 2, 'agent : fiches trop courtes (moins du tiers de la médiane)');
select is((select (a ->> 'per_day')::numeric from jsonb_array_elements(current_setting('t.dash')::jsonb -> 'agents') a
           where a ->> 'name' = 'Zoé'), 12.0, 'agent : fiches par jour actif');
select is((select (a ->> 'median_minutes')::numeric from jsonb_array_elements(current_setting('t.dash')::jsonb -> 'agents') a
           where a ->> 'name' = 'Zoé'), 10.0, 'agent : durée médiane');
select throws_ok($$ select public.org_dashboard('11000000-0000-4000-8000-000000000011') $$, '42501', null,
  'pas de tableau de bord d''une autre organisation');

-- ---------------------------------------------------------------- researcher
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select set_config('t.dash', public.org_dashboard('10000000-0000-4000-8000-000000000010', 30)::text, true);
select is((current_setting('t.dash')::jsonb -> 'quality' ->> 'submissions')::int, 12, 'researcher : pas le projet restreint');
select ok(current_setting('t.dash')::jsonb ? 'agents', 'researcher : section terrain');
select is(jsonb_array_length(current_setting('t.dash')::jsonb -> 'agents'), 1, 'researcher : agents des projets lisibles seulement');
select ok(not (current_setting('t.dash')::jsonb ? 'team'), 'researcher : pas l''équipe');
select ok(not (current_setting('t.dash')::jsonb ? 'usage'), 'researcher : pas la consommation');
select is((current_setting('t.dash')::jsonb -> 'series' -> 0 -> 'active_members'), 'null'::jsonb, 'researcher : pas l''activité des membres');

-- ---------------------------------------------------------------- analyst et viewer
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select set_config('t.dash', public.org_dashboard('10000000-0000-4000-8000-000000000010', 7)::text, true);
select ok(not (current_setting('t.dash')::jsonb ? 'agents'), 'analyst : pas la section terrain nominative');
select is(jsonb_array_length(current_setting('t.dash')::jsonb -> 'surveys'), 1, 'analyst : avancement des enquêtes lisibles');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$ select public.org_dashboard('10000000-0000-4000-8000-000000000010') $$, 'viewer : tableau de bord en lecture');
select throws_ok($$ select public.platform_dashboard() $$, '42501', null, 'viewer : pas la plateforme');

-- ---------------------------------------------------------------- invitations reçues
reset role;
insert into auth.users (id, email, is_anonymous) values ('9a000000-0000-4000-8000-000000000009', 'nouveau@example.org', false);
set local role authenticated;
set local request.jwt.claims to '{"sub": "9a000000-0000-4000-8000-000000000009", "role": "authenticated", "email": "nouveau@example.org"}';
select is((select org_name from public.my_invitations()), 'Labo', 'invité : voit le nom de l''espace qui l''invite');
select is((select role::text from public.my_invitations()), 'analyst', 'invité : voit le rôle proposé');
select lives_ok($$ select public.accept_invitation((select id from public.my_invitations())) $$, 'invité : accepte');
select is((select count(*)::int from public.my_invitations()), 0, 'invitation acceptée : plus listée');
set local request.jwt.claims to '{"sub": "c0000000-0000-4000-8000-000000000003", "role": "authenticated", "email": "carol@example.org"}';
select is((select count(*)::int from public.my_invitations()), 0, 'les invitations des autres ne sont pas visibles');

-- ---------------------------------------------------------------- équipe DataClira
set local request.jwt.claims to '{"sub": "0a000000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal1"}';
select throws_ok($$ select public.platform_dashboard() $$, '42501', null, 'observer sans double authentification : refusé');
set local request.jwt.claims to '{"sub": "0a000000-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2"}';
select set_config('t.plat', public.platform_dashboard(14)::text, true);
select is(current_setting('t.plat')::jsonb ->> 'role', 'observer', 'plateforme : rôle renvoyé');
select is(jsonb_array_length(current_setting('t.plat')::jsonb -> 'series'), 28, 'plateforme : un point par jour, période précédente comprise');
select is((select (a ->> 'availability')::numeric from jsonb_array_elements(current_setting('t.plat')::jsonb -> 'availability') a
           where a ->> 'component' = 'database'), 75.00, 'disponibilité : 3 contrôles sur 4');
select is((select sum((s ->> 'submissions')::int)::int from jsonb_array_elements(current_setting('t.plat')::jsonb -> 'series') s), 15,
  'trafic : fiches de toutes les organisations');
select ok((current_setting('t.plat')::jsonb -> 'growth' ->> 'mau')::int >= 2, 'croissance : actifs du mois');
select is(jsonb_array_length(current_setting('t.plat')::jsonb -> 'growth' -> 'cohorts') >= 1, true, 'croissance : cohortes');
select is((select count(*)::int from public.platform_staff()), 2, 'équipe DataClira listée');
select throws_ok($$ select public.platform_set_admin_by_email('remi@example.org', 'support') $$, '42501', null,
  'observer : ne nomme personne');
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}';
select lives_ok($$ select public.platform_set_admin_by_email('remi@example.org', 'support') $$, 'superadmin : nomme par e-mail');
select throws_ok($$ select public.platform_set_admin_by_email('inconnu@example.org', 'support') $$, 'P0002', null,
  'adresse inconnue : refusée');
select is((select role::text from public.platform_staff() where email = 'remi@example.org'), 'support', 'nouveau membre support');
reset role;

select * from finish();
rollback;
