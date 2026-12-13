-- Tests des rôles : chaque bloc agit sous l'identité d'un membre et vérifie ce qu'il
-- peut lire ou écrire. Une erreur arrête le script (ON_ERROR_STOP).
\set ON_ERROR_STOP on
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Comptes : inv (investigateur), ctl (contrôleur), sup (superviseur de e1), e1, e2 (enquêteurs), x (autre organisation).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'inv@test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ctl@test'),
  ('00000000-0000-0000-0000-0000000000a3', 'sup@test'),
  ('00000000-0000-0000-0000-0000000000e1', 'e1@test'),
  ('00000000-0000-0000-0000-0000000000e2', 'e2@test'),
  ('00000000-0000-0000-0000-0000000000ff', 'x@test');

create function pg_temp.agir(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  execute 'set role authenticated';
end $$;

create function pg_temp.verifier(ok boolean, message text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'ÉCHEC : %', message; end if;
  raise notice 'ok : %', message;
end $$;

-- L'investigateur crée l'organisation, l'équipe, un formulaire publié.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a1');
insert into public.organisations (id, nom) values ('11111111-1111-1111-1111-111111111111', 'ONG Test');
insert into public.membres (organisation_id, user_id, role) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000a2', 'controleur'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000a3', 'superviseur'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000e1', 'enqueteur'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000e2', 'enqueteur');
insert into public.supervisions values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000e1');
insert into public.formulaires (id, organisation_id, nom, publie) values
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'Dépistage', true);
select pg_temp.verifier((select count(*) from public.membres) = 5, 'investigateur voit toute l''équipe (créateur inclus)');
reset role;

-- Un superviseur ne peut pas superviser un contrôleur.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  insert into public.supervisions values
    ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a2');
  raise exception 'ÉCHEC : supervision d''un non-enquêteur acceptée';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'ok : supervision d''un non-enquêteur refusée';
end $$;
reset role;

-- Les enquêteurs envoient des fiches, sans pouvoir les relire.
select pg_temp.agir('00000000-0000-0000-0000-0000000000e1');
insert into public.fiches (organisation_id, formulaire_id, identifiant, donnees) values
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'ENF-001', '{"poids_kg": 8100}');
select pg_temp.verifier((select count(*) from public.fiches) = 0, 'enquêteur ne relit pas sa propre fiche');
select pg_temp.verifier((select count(*) from public.formulaires) = 1, 'enquêteur lit le formulaire publié');
do $$ begin
  insert into public.fiches (organisation_id, formulaire_id, enqueteur_id, donnees) values
    ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-0000000000e2', '{}');
  raise exception 'ÉCHEC : fiche envoyée au nom d''un autre';
exception when insufficient_privilege then raise notice 'ok : fiche au nom d''un autre refusée';
end $$;
reset role;
select pg_temp.agir('00000000-0000-0000-0000-0000000000e2');
insert into public.fiches (organisation_id, formulaire_id, identifiant, donnees) values
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'ENF-002', '{"age_mois": 72}');
reset role;

-- L'investigateur voit tout et crée le rapport des données aberrantes.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a1');
select pg_temp.verifier((select count(*) from public.fiches) = 2, 'investigateur voit toutes les fiches');
insert into public.anomalies_fiches (organisation_id, fiche_id, enqueteur_id, variable, valeur, probleme)
select organisation_id, id, '00000000-0000-0000-0000-0000000000ff', 'poids_kg', '8100', 'Poids hors plage' from public.fiches where identifiant = 'ENF-001';
insert into public.anomalies_fiches (organisation_id, fiche_id, enqueteur_id, variable, valeur, probleme)
select organisation_id, id, '00000000-0000-0000-0000-0000000000ff', 'age_mois', '72', 'Âge hors cible' from public.fiches where identifiant = 'ENF-002';
select pg_temp.verifier(
  (select enqueteur_id from public.anomalies_fiches where variable = 'poids_kg') = '00000000-0000-0000-0000-0000000000e1',
  'enquêteur de l''anomalie recopié depuis la fiche (valeur envoyée ignorée)');
select pg_temp.verifier((select identifiant from public.anomalies_fiches where variable = 'age_mois') = 'ENF-002', 'identifiant recopié');
reset role;

-- Contrôleur : lit tout, ne modifie rien.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a2');
select pg_temp.verifier((select count(*) from public.fiches) = 2, 'contrôleur voit toutes les fiches');
select pg_temp.verifier((select count(*) from public.anomalies_fiches) = 2, 'contrôleur voit toutes les anomalies');
update public.fiches set donnees = '{}';
delete from public.fiches;
update public.anomalies_fiches set statut = 'corrigee';
reset role;
select pg_temp.verifier((select count(*) from public.fiches where donnees <> '{}') = 2, 'contrôleur : modifications et suppressions sans effet');
select pg_temp.verifier((select count(*) from public.anomalies_fiches where statut = 'a_verifier') = 2, 'contrôleur : statuts inchangés');

-- Superviseur : seulement les anomalies de ses enquêteurs, aucune fiche.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a3');
select pg_temp.verifier((select count(*) from public.fiches) = 0, 'superviseur ne voit aucune fiche brute');
select pg_temp.verifier((select count(*) from public.anomalies_fiches) = 1, 'superviseur voit 1 anomalie (celle de e1)');
select pg_temp.verifier((select identifiant from public.anomalies_fiches) = 'ENF-001', 'superviseur : la bonne fiche');
select pg_temp.verifier((select count(*) from public.membres) = 2, 'superviseur voit lui-même et son enquêteur');
reset role;

-- Enquêteur : aucune anomalie, pas l'équipe.
select pg_temp.agir('00000000-0000-0000-0000-0000000000e1');
select pg_temp.verifier((select count(*) from public.anomalies_fiches) = 0, 'enquêteur ne voit pas les anomalies');
select pg_temp.verifier((select count(*) from public.membres) = 1, 'enquêteur ne voit que lui-même');
reset role;

-- Compte d'une autre organisation : rien.
select pg_temp.agir('00000000-0000-0000-0000-0000000000ff');
select pg_temp.verifier((select count(*) from public.organisations) = 0, 'autre compte : organisation invisible');
select pg_temp.verifier((select count(*) from public.fiches) + (select count(*) from public.anomalies_fiches) = 0, 'autre compte : aucune donnée');
do $$ begin
  insert into public.fiches (organisation_id, formulaire_id, donnees) values
    ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '{}');
  raise exception 'ÉCHEC : fiche envoyée par un non-membre';
exception when insufficient_privilege then raise notice 'ok : fiche d''un non-membre refusée';
end $$;
reset role;

-- Superviseur désactivé : plus rien.
update public.membres set actif = false where user_id = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.agir('00000000-0000-0000-0000-0000000000a3');
select pg_temp.verifier((select count(*) from public.anomalies_fiches) = 0, 'membre désactivé : plus d''accès');
reset role;

\echo 'Tous les tests RLS sont passés.'
