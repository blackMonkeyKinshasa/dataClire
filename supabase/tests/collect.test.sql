-- Tests de la collecte terrain (après organisations.test.sql : même organisation, mêmes comptes).
\set ON_ERROR_STOP on
grant select, insert, update, delete on all tables in schema public to authenticated;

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

-- Fiche de référence : charge canonique et empreinte calculées par lib/collect/form.ts (JavaScript).
create temp table ref as select
  '{"answers":{"age_mois":24,"child_id":"ENF-é1"},"completedAt":"2026-03-01T09:05:00Z","id":"33333333-3333-4333-8333-333333333333","startedAt":"2026-03-01T09:00:00Z","surveyId":"44444444-4444-4444-8444-444444444444","version":1}'::text as charge,
  '53616c3383d950a149f0e988f87271a65ffa44de002581af950559322d5be97e'::text as empreinte;
grant select on ref to authenticated;
select pg_temp.verifier(encode(sha256(convert_to(charge, 'UTF8')), 'hex') = empreinte, 'même empreinte SHA-256 en JavaScript et en SQL') from ref;

-- L'investigateur crée l'enquête, publie la version 1 et l'attribue à e1.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a1');
insert into public.enquetes (id, organisation_id, titre, statut) values
  ('44444444-4444-4444-8444-444444444444', '11111111-1111-1111-1111-111111111111', 'Dépistage', 'en_collecte');
insert into public.formulaires (organisation_id, enquete_id, nom, version, definition, publie) values
  ('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-8444-444444444444', 'Dépistage', 1, '{"questions": []}', true);
insert into public.attributions (enquete_id, enqueteur_id) values
  ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-0000000000e1');
do $$ begin
  update public.formulaires set definition = '{"questions": [1]}' where enquete_id = '44444444-4444-4444-8444-444444444444';
  raise exception 'ÉCHEC : version publiée modifiée';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'ok : une version publiée est figée';
end $$;
do $$ begin
  insert into public.attributions (enquete_id, enqueteur_id) values ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-0000000000a2');
  raise exception 'ÉCHEC : attribution à un non-enquêteur';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'ok : attribution réservée aux enquêteurs';
end $$;
reset role;

-- e1 : voit son enquête, envoie la fiche ; le renvoi n'ajoute rien.
select pg_temp.agir('00000000-0000-0000-0000-0000000000e1');
select pg_temp.verifier((select count(*) from public.enquetes) = 1, 'e1 voit l''enquête attribuée');
select pg_temp.verifier((select count(*) from public.formulaires where enquete_id is not null) = 1, 'e1 voit la version publiée');
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', charge, 'empreinte', empreinte)))->0->>'status' = 'stored',
  'fiche reçue (empreinte vérifiée par la base)') from ref;
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', charge, 'empreinte', empreinte)))->0->>'status' = 'duplicate',
  'renvoi après coupure : doublon reconnu') from ref;
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', replace(charge, '24', '25'), 'empreinte', empreinte)))->0->>'reason' = 'checksum',
  'fiche modifiée en route : refusée') from ref;
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', replace(charge, '24', '25'),
    'empreinte', encode(sha256(convert_to(replace(charge, '24', '25'), 'UTF8')), 'hex'))))->0->>'reason' = 'conflict',
  'même identifiant, autre contenu : conflit, refusé') from ref;
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', replace(replace(charge, '"version":1', '"version":7'), '3333-4333', '3333-4334'),
    'empreinte', encode(sha256(convert_to(replace(replace(charge, '"version":1', '"version":7'), '3333-4333', '3333-4334'), 'UTF8')), 'hex'))))->0->>'status' = 'review',
  'version inconnue : gardée, à vérifier') from ref;
select pg_temp.verifier(
  public.recevoir_fiches('[{"charge": "pas du json", "empreinte": "x"}]')->0->>'status' = 'rejected',
  'charge illisible : refusée sans erreur');
select pg_temp.verifier((select count(*) from public.fiches) = 0, 'e1 ne relit aucune fiche');
do $$ begin
  insert into public.fiches (organisation_id, formulaire_id, donnees)
    select '11111111-1111-1111-1111-111111111111', id, '{}' from public.formulaires limit 1;
  raise exception 'ÉCHEC : insertion directe par un enquêteur';
exception when insufficient_privilege then raise notice 'ok : insertion directe refusée (passer par recevoir_fiches)';
end $$;
reset role;

-- e2 : enquête non attribuée → invisible et envoi refusé.
select pg_temp.agir('00000000-0000-0000-0000-0000000000e2');
select pg_temp.verifier((select count(*) from public.enquetes) = 0, 'e2 ne voit pas l''enquête non attribuée');
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', replace(charge, '3333-4333', '3333-4335'),
    'empreinte', encode(sha256(convert_to(replace(charge, '3333-4333', '3333-4335'), 'UTF8')), 'hex'))))->0->>'reason' = 'not_assigned',
  'e2 : enquête non attribuée, refusée') from ref;
reset role;

-- Enquête fermée : la fiche saisie avant arrive quand même, à vérifier.
update public.enquetes set statut = 'fermee';
select pg_temp.agir('00000000-0000-0000-0000-0000000000e1');
select pg_temp.verifier(
  public.recevoir_fiches(jsonb_build_array(jsonb_build_object('charge', replace(charge, '3333-4333', '3333-4336'),
    'empreinte', encode(sha256(convert_to(replace(charge, '3333-4333', '3333-4336'), 'UTF8')), 'hex'))))->0->>'status' = 'review',
  'enquête fermée : fiche gardée, à vérifier') from ref;
reset role;

-- L'investigateur voit les fiches reçues avec leur statut.
select pg_temp.agir('00000000-0000-0000-0000-0000000000a1');
select pg_temp.verifier((select count(*) from public.fiches where enquete_id is not null) = 3, 'investigateur : 3 fiches de collecte');
select pg_temp.verifier((select statut from public.fiches where id = '33333333-3333-4333-8333-333333333333') = 'conforme', 'fiche de référence conforme');
select pg_temp.verifier((select donnees->>'child_id' from public.fiches where id = '33333333-3333-4333-8333-333333333333') = 'ENF-é1', 'réponses intactes (accents compris)');
reset role;

\echo 'Tous les tests de collecte sont passés.'
