-- Organisation facultative, invitations, personnes de terrain de l'organisation (migration 20261226090000).
-- Acteurs : Bob (owner de Labo), Erin (analyst), Iris (a un compte, invitée), Nora (pas
-- encore de compte), Zed (owner d'une autre organisation).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, last_sign_in_at) values
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false, now()),
  ('e0000000-0000-4000-8000-000000000005', 'erin@example.org', false, now()),
  ('a1000000-0000-4000-8000-000000000001', 'iris@example.org', false, now()),
  ('c3000000-0000-4000-8000-000000000003', 'zed@example.org', false, now());
update public.profiles set full_name = 'Bob Owner' where id = 'b0000000-0000-4000-8000-000000000002';
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo', 'labo-org-people'),
  ('11000000-0000-4000-8000-000000000011', 'team', 'Ailleurs', 'ailleurs-org-people');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000005', 'analyst'),
  ('11000000-0000-4000-8000-000000000011', 'c3000000-0000-4000-8000-000000000003', 'owner');
insert into public.research_projects (id, org_id, name, created_by) values
  ('20000000-0000-4000-8000-000000000020', '10000000-0000-4000-8000-000000000010', 'Nutrition', 'b0000000-0000-4000-8000-000000000002'),
  ('21000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000010', 'Écoles', 'b0000000-0000-4000-8000-000000000002');
insert into public.surveys (id, org_id, project_id, title, status, created_by) values
  ('40000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020', 'Ménages', 'open', 'b0000000-0000-4000-8000-000000000002'),
  ('41000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'Écoles', 'open', 'b0000000-0000-4000-8000-000000000002'),
  ('42000000-0000-4000-8000-000000000042', '10000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000021', 'Ancienne', 'closed', 'b0000000-0000-4000-8000-000000000002');

-- ---------------------------------------------------------------- inscription sans organisation
select is((select count(*)::int from public.organization_members m join public.organizations o on o.id = m.org_id
           where m.user_id = 'a1000000-0000-4000-8000-000000000001'), 1, 'inscription : un seul espace, personnel');
select is((select o.kind::text from public.organization_members m join public.organizations o on o.id = m.org_id
           where m.user_id = 'a1000000-0000-4000-8000-000000000001'), 'personal', 'aucune organisation imposée');

-- ---------------------------------------------------------------- invitations
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
\o /dev/null
select set_config('t.iris_inv', public.invite_member('10000000-0000-4000-8000-000000000010', 'Iris@Example.org', 'researcher')::text, true);
\o
select ok(public.invitation_has_account(current_setting('t.iris_inv')::uuid), 'compte existant détecté');
\o /dev/null
select set_config('t.nora_inv', public.invite_member('10000000-0000-4000-8000-000000000010', 'nora@example.org', 'analyst')::text, true);
\o
select ok(not public.invitation_has_account(current_setting('t.nora_inv')::uuid), 'pas de compte : un lien sera envoyé');
select is(public.invite_member('10000000-0000-4000-8000-000000000010', 'nora@example.org', 'researcher'), current_setting('t.nora_inv')::uuid,
  'inviter de nouveau : même invitation, reprise');
select is((select role::text from public.organization_invitations where id = current_setting('t.nora_inv')::uuid), 'researcher', 'nouveau rôle gardé');
select throws_ok($$ select public.invite_member('10000000-0000-4000-8000-000000000010', 'pas-une-adresse', 'viewer') $$,
  '22023', null, 'adresse invalide refusée');

set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.invite_member('10000000-0000-4000-8000-000000000010', 'x@example.org', 'viewer') $$,
  '42501', null, 'analyste : n''invite pas');
select throws_ok($$ select public.invitation_has_account('$$ || current_setting('t.iris_inv') || $$') $$,
  'P0002', null, 'analyste : ne sait pas qui a un compte');

-- Iris : notification à accepter ou refuser.
set local request.jwt.claims to '{"sub": "a1000000-0000-4000-8000-000000000001", "role": "authenticated", "email": "iris@example.org"}';
select is((select kind || '|' || (data ->> 'org') || '|' || (data ->> 'by') from public.notifications), 'org.invitation|Labo|Bob Owner',
  'compte existant : notification d''invitation');
select is((select count(*)::int from public.my_invitations()), 1, 'invitation visible');
select lives_ok($$ select public.accept_invitation('$$ || current_setting('t.iris_inv') || $$') $$, 'Iris accepte');
select is((select count(*)::int from public.notifications where kind = 'org.invitation'), 0, 'notification retirée après réponse');
select is((select count(*)::int from public.organization_members where user_id = 'a1000000-0000-4000-8000-000000000001'), 2,
  'Iris : espace personnel + Labo (plusieurs organisations)');
reset role;

-- Nora s'inscrit après l'invitation : la notification l'attend.
insert into auth.users (id, email, is_anonymous) values ('d4000000-0000-4000-8000-000000000004', 'nora@example.org', false);
select is((select kind from public.notifications where user_id = 'd4000000-0000-4000-8000-000000000004'), 'org.invitation',
  'inscription : invitation en attente notifiée');
set local role authenticated;
set local request.jwt.claims to '{"sub": "d4000000-0000-4000-8000-000000000004", "role": "authenticated", "email": "nora@example.org"}';
select lives_ok($$ select public.decline_invitation('$$ || current_setting('t.nora_inv') || $$') $$, 'Nora refuse');
select is((select count(*)::int from public.my_invitations()), 0, 'refusée : plus proposée');
select is((select count(*)::int from public.organization_members where user_id = 'd4000000-0000-4000-8000-000000000004'), 1, 'Nora : pas membre');
select throws_ok($$ select public.accept_invitation('$$ || current_setting('t.nora_inv') || $$') $$, 'P0002', null, 'refusée : ne s''accepte plus');
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is((select kind || '|' || (data ->> 'email') from public.notifications where kind like 'org.invitation%'), 'org.invitation_declined|nora@example.org',
  'l''auteur de l''invitation est prévenu du refus');
select isnt(public.invite_member('10000000-0000-4000-8000-000000000010', 'nora@example.org', 'viewer'), current_setting('t.nora_inv')::uuid,
  'après un refus : nouvelle invitation possible');
reset role;
update public.organization_invitations set expires_at = now() - interval '1 minute'
where email = 'nora@example.org' and revoked_at is null;
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$ select public.invite_member('10000000-0000-4000-8000-000000000010', 'nora@example.org', 'viewer') $$, 'expirée : remplacée');
select is((select count(*)::int from public.organization_invitations where email = 'nora@example.org' and revoked_at is null), 1,
  'une seule invitation en cours');

-- ---------------------------------------------------------------- personnes de terrain de l'organisation
\o /dev/null
select set_config('t.sam', agent_id::text, true) from public.create_org_field_agent('10000000-0000-4000-8000-000000000010', 'Sam', 'supervisor');
select set_config('t.tia', agent_id::text, true) from public.create_field_agent('21000000-0000-4000-8000-000000000021', 'Tia', 'supervisor');
select set_config('t.ali', agent_id::text, true) from public.create_field_agent('20000000-0000-4000-8000-000000000020', 'Ali');
select set_config('t.ben', agent_id::text, true) from public.create_org_field_agent('10000000-0000-4000-8000-000000000010', 'Ben');
\o
select is((select project_id from public.field_agents where id = current_setting('t.sam')::uuid), null, 'créé dans l''organisation, sans projet');
select is((select count(*)::int from public.field_agents), 4, 'chercheur : voit toutes les personnes de l''organisation');

-- L'organisation choisit le superviseur de chaque enquêteur.
select lives_ok($$ update public.field_agents set supervisor_id = '$$ || current_setting('t.sam') || $$' where id = '$$ || current_setting('t.ali') || $$' $$,
  'Ali : équipe de Sam');
select throws_ok($$ update public.field_agents set supervisor_id = '$$ || current_setting('t.ben') || $$' where id = '$$ || current_setting('t.ali') || $$' $$,
  '22023', null, 'un enquêteur n''est pas superviseur');

-- Sam ajouté à une enquête d'un autre projet : il y amène Ali.
select lives_ok($$ insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '41000000-0000-4000-8000-000000000041', '$$ || current_setting('t.sam') || $$') $$,
  'superviseur sur une enquête d''un autre projet de l''organisation');
select is((select supervisor_id::text from public.survey_assignments where survey_id = '41000000-0000-4000-8000-000000000041'
           and agent_id = current_setting('t.ali')::uuid), current_setting('t.sam'), 'son équipe d''organisation suit');
select lives_ok($$ insert into public.survey_supervisors (org_id, survey_id, agent_id) values
  ('10000000-0000-4000-8000-000000000010', '42000000-0000-4000-8000-000000000042', '$$ || current_setting('t.tia') || $$'),
  ('10000000-0000-4000-8000-000000000010', '41000000-0000-4000-8000-000000000041', '$$ || current_setting('t.tia') || $$') $$,
  'Tia encadre aussi (dont une enquête clôturée)');

-- Ben passe dans l'équipe de Tia : il rejoint ses enquêtes non clôturées.
update public.field_agents set supervisor_id = current_setting('t.tia')::uuid where id = current_setting('t.ben')::uuid;
select is((select supervisor_id::text from public.survey_assignments where survey_id = '41000000-0000-4000-8000-000000000041'
           and agent_id = current_setting('t.ben')::uuid), current_setting('t.tia'), 'nouvel enquêteur : rejoint l''équipe sur l''enquête ouverte');
select is((select count(*)::int from public.survey_assignments where survey_id = '42000000-0000-4000-8000-000000000042'), 0,
  'enquête clôturée : inchangée');
-- Ali passe de Sam à Tia : il change d'équipe sur l'enquête.
update public.field_agents set supervisor_id = current_setting('t.tia')::uuid where id = current_setting('t.ali')::uuid;
select is((select supervisor_id::text from public.survey_assignments where survey_id = '41000000-0000-4000-8000-000000000041'
           and agent_id = current_setting('t.ali')::uuid), current_setting('t.tia'), 'changement d''équipe propagé');
-- Plus de superviseur : sans équipe sur l'enquête, mais garde l'enquête.
update public.field_agents set supervisor_id = null where id = current_setting('t.ali')::uuid;
select is((select coalesce(supervisor_id::text, 'aucun') from public.survey_assignments where survey_id = '41000000-0000-4000-8000-000000000041'
           and agent_id = current_setting('t.ali')::uuid), 'aucun', 'sans superviseur : garde l''enquête, sans équipe');
-- Tia retirée : son équipe d'organisation est libérée.
select public.revoke_field_agent(current_setting('t.tia')::uuid);
select is((select supervisor_id from public.field_agents where id = current_setting('t.ben')::uuid), null, 'superviseur retiré : équipe libérée');

-- Autre organisation : rien.
set local request.jwt.claims to '{"sub": "c3000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.field_agents), 0, 'autre organisation : ne voit personne');
\o /dev/null
select set_config('t.zoe', agent_id::text, true) from public.create_org_field_agent('11000000-0000-4000-8000-000000000011', 'Zoé', 'supervisor');
\o
select throws_ok($$ select public.create_org_field_agent('10000000-0000-4000-8000-000000000010', 'Intrus') $$, 'P0002', null,
  'créer dans une organisation dont on n''est pas membre : refusé');
reset role;
select throws_ok($$ update public.field_agents set supervisor_id = '$$ || current_setting('t.zoe') || $$' where id = '$$ || current_setting('t.ben') || $$' $$,
  '22023', null, 'superviseur d''une autre organisation : refusé');
set local role authenticated;
set local request.jwt.claims to '{"sub": "e0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.field_agents), 0, 'analyste : ne voit pas les noms');
select is((select count(*)::int from public.project_agent_pseudonyms('20000000-0000-4000-8000-000000000020')), 4,
  'analyste : pseudonymes de toute l''organisation');
reset role;

-- Projet supprimé : les personnes restent dans l'organisation.
delete from public.research_projects where id = '20000000-0000-4000-8000-000000000020';
select is((select project_id from public.field_agents where id = current_setting('t.ali')::uuid), null, 'projet supprimé : Ali reste');
select is((select count(*)::int from public.field_agents where org_id = '10000000-0000-4000-8000-000000000010'
           group by org_id having count(distinct pseudonym) = count(*)), 4, 'pseudonymes uniques dans l''organisation');

select * from finish();
rollback;
