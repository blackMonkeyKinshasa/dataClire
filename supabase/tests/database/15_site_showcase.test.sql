-- Site public (migration 20261221090000, ADR 0016) : réglages du pied de page, logos
-- d'organisation, logo exigé pour la vérification, vitrine sans compte.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.org', false, '{"full_name": "Alice"}'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.org', false, '{"full_name": "Bob"}'),
  ('5a000000-0000-4000-8000-000000000005', 'sam@example.org', false, '{}'),
  ('5b000000-0000-4000-8000-000000000006', 'sue@example.org', false, '{}');
insert into public.platform_admins (user_id, role) values
  ('5a000000-0000-4000-8000-000000000005', 'superadmin'),
  ('5b000000-0000-4000-8000-000000000006', 'support');
insert into public.organizations (id, kind, name, slug) values
  ('10000000-0000-4000-8000-000000000010', 'team', 'Labo Kwilu', 'labo-kwilu-showcase'),
  ('20000000-0000-4000-8000-000000000020', 'team', 'Institut Vérifié', 'institut-verifie'),
  ('30000000-0000-4000-8000-000000000030', 'team', 'Vérifié sans logo', 'verifie-sans-logo');
insert into public.organization_members (org_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000002', 'researcher');
update public.organizations set verified_at = now() - interval '2 days',
  logo_path = '20000000-0000-4000-8000-000000000020/logo-5.webp'
where id = '20000000-0000-4000-8000-000000000020';
update public.organizations set verified_at = now() where id = '30000000-0000-4000-8000-000000000030';
insert into storage.objects (bucket_id, name, owner) values
  ('org-logos', '10000000-0000-4000-8000-000000000010/logo-1.png', 'a0000000-0000-4000-8000-000000000001');

select is((select public from storage.buckets where id = 'org-logos'), true, 'bucket des logos public');
select is((select file_size_limit from storage.buckets where id = 'org-logos'), 524288::bigint, 'logos : 512 Kio au plus');
select ok(not (select 'image/svg+xml' = any(allowed_mime_types) from storage.buckets where id = 'org-logos'), 'pas de SVG');
select throws_ok($$ update public.organizations set logo_path = '20000000-0000-4000-8000-000000000020/logo-1.png'
  where id = '10000000-0000-4000-8000-000000000010' $$, '23514', null, 'logo hors de son dossier refusé');

-- ---------------------------------------------------------------- sans compte
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select is((select count(*)::int from public.site_settings), 1, 'réglages lisibles sans compte');
select is((select count(*)::int from public.public_showcase()), 1, 'vitrine : vérifiées avec logo seulement');
select is((select name from public.public_showcase()), 'Institut Vérifié', 'vitrine : nom');
select throws_ok($$ update public.site_settings set tagline = 'x' $$, '42501', null, 'anon : aucune écriture');
select throws_ok($$ select public.platform_update_site_settings('{}') $$, '42501', null, 'anon : pas de fonction d''écriture');

-- ---------------------------------------------------------------- logo de l'organisation
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$ select public.set_org_logo('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000010/logo-1.png') $$,
  '42501', null, 'chercheur : ne change pas le logo');
select throws_ok($$ update public.organizations set logo_path = null where id = '10000000-0000-4000-8000-000000000010' $$,
  '42501', null, 'colonne logo_path non modifiable directement');

set local request.jwt.claims to '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Kwilu ASBL', 'ngo', 'CD', 'contact@labo.example.org') $$,
  '22023', 'Ajoutez le logo de l''organisation avant de demander la vérification', 'vérification : logo exigé');
select throws_ok($$ select public.set_org_logo('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000010/logo-9.png') $$,
  'P0002', null, 'fichier absent : refusé');
select throws_ok($$ select public.set_org_logo('10000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000020/logo-5.webp') $$,
  '42501', null, 'logo d''une autre organisation : refusé');
select lives_ok($$ select public.set_org_logo('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000010/logo-1.png') $$,
  'propriétaire : logo posé');
select is((select logo_path from public.organizations where id = '10000000-0000-4000-8000-000000000010'),
  '10000000-0000-4000-8000-000000000010/logo-1.png', 'chemin enregistré');
select lives_ok($$ select public.request_org_verification('10000000-0000-4000-8000-000000000010', 'Labo Kwilu ASBL', 'ngo', 'CD', 'contact@labo.example.org') $$,
  'avec logo : demande acceptée');
select throws_ok($$ select public.set_org_logo('10000000-0000-4000-8000-000000000010', null) $$,
  '22023', null, 'en cours d''examen : le logo ne peut pas être retiré');
select is((select count(*)::int from public.audit_logs where org_id = '10000000-0000-4000-8000-000000000010' and action = 'org.logo_set'), 1, 'logo journalisé');

-- Dépôt dans le stockage : dossier de son organisation seulement.
select lives_ok($$ insert into storage.objects (bucket_id, name, owner) values
  ('org-logos', '10000000-0000-4000-8000-000000000010/logo-2.png', 'a0000000-0000-4000-8000-000000000001') $$, 'dépôt dans son dossier');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner) values
  ('org-logos', '20000000-0000-4000-8000-000000000020/logo-2.png', 'a0000000-0000-4000-8000-000000000001') $$, '42501', null, 'dépôt chez une autre organisation refusé');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner) values
  ('org-logos', '10000000-0000-4000-8000-000000000010/logo.svg', 'a0000000-0000-4000-8000-000000000001') $$, '42501', null, 'nom de fichier libre refusé');

-- ---------------------------------------------------------------- réglages du site
select throws_ok($$ select public.platform_update_site_settings('{"tagline": "x"}') $$, '42501', null, 'membre : pas de réglage du site');
set local request.jwt.claims to '{"sub": "5b000000-0000-4000-8000-000000000006", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select public.platform_update_site_settings('{"tagline": "x"}') $$, '42501', null, 'support : pas de réglage du site');
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.platform_update_site_settings('{"tagline": "x"}') $$, '42501', null, 'superadmin sans double authentification : refusé');
set local request.jwt.claims to '{"sub": "5a000000-0000-4000-8000-000000000005", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select public.platform_update_site_settings('{"facebook_url": "http://facebook.com/x"}') $$, '23514', null, 'réseaux : https seulement');
select throws_ok($$ select public.platform_update_site_settings('{"extra_links": [{"label": "Blog", "url": "javascript:alert(1)"}]}') $$, '22023', null, 'lien libre : pas de javascript:');
select lives_ok($$ select public.platform_update_site_settings('{"tagline": " Données propres ", "contact_email": "Contact@DataClira.org",
  "linkedin_url": "https://www.linkedin.com/company/dataclira", "extra_links": [{"label": "Blog", "url": "https://blog.example.org"}, {"label": "FAQ", "url": "/app/faq"}],
  "show_partners": false}') $$, 'superadmin : réglages enregistrés');
select is((select tagline from public.site_settings), 'Données propres', 'texte nettoyé');
select is((select contact_email from public.site_settings), 'contact@dataclira.org', 'e-mail en minuscules');
select is((select jsonb_array_length(extra_links) from public.site_settings), 2, 'liens libres enregistrés');
select is((select count(*)::int from public.public_showcase()), 0, 'vitrine masquée par le réglage');
select is((select count(*)::int from public.platform_audit_logs where action = 'site.settings_updated'), 1, 'modification journalisée');
select is(public.platform_org_logo('10000000-0000-4000-8000-000000000010'), '10000000-0000-4000-8000-000000000010/logo-1.png', 'console : logo lu pour l''examen');

select * from finish();
rollback;
