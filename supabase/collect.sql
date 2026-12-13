-- DataClira — Collecte terrain (enquêtes, versions, attributions, réception des fiches)
-- Phase cloud, PAS ENCORE ACTIVÉE. À coller APRÈS schema.sql, connexions.sql et organisations.sql.
--
-- Même modèle que le serveur local (lib/collect/server) :
--   - le superviseur de l'espace « Collecte terrain » = rôle `investigateur` ;
--   - un enquêteur = un membre `enqueteur` (compte Supabase créé par l'investigateur) ;
--   - une enquête a un brouillon de questionnaire et des versions publiées
--     (lignes de `formulaires`, jamais modifiées : une fiche garde sa version) ;
--   - une fiche est identifiée par l'UUID créé SUR LE TÉLÉPHONE : la renvoyer après
--     une coupure est sans danger (« duplicate »), jamais de doublon.
--
-- Réception : uniquement par la fonction recevoir_fiches(lot). Elle vérifie elle-même
-- l'empreinte SHA-256 de chaque fiche (calculée sur le téléphone, sur le JSON canonique
-- envoyé tel quel dans `charge`) : une fiche abîmée ou modifiée en route est refusée
-- et reste sur le téléphone. L'insertion directe dans `fiches` est retirée à l'enquêteur.

create type public.statut_enquete as enum ('brouillon', 'en_collecte', 'fermee');
create type public.statut_fiche as enum ('conforme', 'a_verifier');

create table public.enquetes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  titre text not null check (char_length(titre) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  statut public.statut_enquete not null default 'brouillon',
  -- Questionnaire en cours de modification (le « dictionnaire des variables »).
  brouillon jsonb not null default '{"questions": []}'::jsonb,
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);

create index enquetes_org_idx on public.enquetes (organisation_id);

-- Versions publiées : une ligne de `formulaires` par version, rattachée à l'enquête.
alter table public.formulaires add column enquete_id uuid references public.enquetes (id) on delete cascade;
create unique index formulaires_enquete_version_idx on public.formulaires (enquete_id, version) where enquete_id is not null;
-- Deux enquêtes peuvent porter le même titre : l'unicité par nom ne vaut plus que hors enquête.
alter table public.formulaires drop constraint formulaires_organisation_id_nom_version_key;
create unique index formulaires_nom_version_idx on public.formulaires (organisation_id, nom, version) where enquete_id is null;

-- Quelles enquêtes chaque enquêteur peut saisir.
create table public.attributions (
  organisation_id uuid not null,
  enquete_id uuid not null references public.enquetes (id) on delete cascade,
  enqueteur_id uuid not null,
  primary key (enquete_id, enqueteur_id),
  foreign key (organisation_id, enqueteur_id) references public.membres (organisation_id, user_id) on delete cascade
);

create index attributions_enqueteur_idx on public.attributions (organisation_id, enqueteur_id);

-- Fiches de la collecte : version, empreinte, statut de contrôle.
alter table public.fiches
  add column enquete_id uuid references public.enquetes (id) on delete restrict,
  add column version integer,
  add column empreinte text check (empreinte ~ '^[0-9a-f]{64}$'),
  add column debut_le timestamptz,
  add column statut public.statut_fiche not null default 'conforme',
  add column problemes jsonb not null default '[]'::jsonb;

create index fiches_enquete_idx on public.fiches (enquete_id, recu_le desc);

-- ——— Cohérence

-- L'organisation d'une attribution est celle de l'enquête ; l'attribué est un enquêteur.
create or replace function public.attribution_coherente()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select organisation_id into new.organisation_id from public.enquetes where id = new.enquete_id;
  if (select role from public.membres where organisation_id = new.organisation_id and user_id = new.enqueteur_id) is distinct from 'enqueteur' then
    raise exception 'attribution : % n''est pas enquêteur de cette organisation', new.enqueteur_id;
  end if;
  return new;
end;
$$;

create trigger attributions_coherentes
  before insert or update on public.attributions
  for each row execute function public.attribution_coherente();

-- Une version publiée est figée : ni modifiée ni supprimée tant que l'enquête existe.
create or replace function public.version_figee()
returns trigger language plpgsql as $$
begin
  if old.enquete_id is not null and old.publie then
    if tg_op = 'DELETE' then
      -- Suppression en cascade de l'enquête entière : autorisée.
      if exists (select 1 from public.enquetes where id = old.enquete_id) then
        raise exception 'version publiée : suppression interdite';
      end if;
      return old;
    end if;
    if new.definition is distinct from old.definition or new.version is distinct from old.version
       or new.enquete_id is distinct from old.enquete_id or not new.publie then
      raise exception 'version publiée : modification interdite (publiez une nouvelle version)';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger formulaires_versions_figees
  before update or delete on public.formulaires
  for each row execute function public.version_figee();

create or replace function public.enquete_modifiee()
returns trigger language plpgsql as $$
begin
  new.modifie_le := now();
  return new;
end;
$$;

create trigger enquetes_modifiees
  before update on public.enquetes
  for each row execute function public.enquete_modifiee();

-- ——— Réception des fiches (idempotente, empreinte vérifiée par la base)
--
-- lot : tableau JSON (50 au plus) de { "charge": "<JSON canonique>", "empreinte": "<sha256>",
--       "problemes": [ { "question": "...", "issue": "..." } ] }.
-- `charge` est exactement le texte haché sur le téléphone (canonicalJson de lib/collect/form.ts) :
--   { "answers", "completedAt", "id", "startedAt", "surveyId", "version" }.
-- Réponse : un accusé par fiche { id, status: stored | duplicate | review | rejected, reason }.

create or replace function public.recevoir_fiches(lot jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  moi uuid := auth.uid();
  element jsonb;
  charge jsonb;
  fiche_id uuid;
  e public.enquetes%rowtype;
  f_id uuid;
  role_membre public.org_role;
  issues jsonb;
  existante record;
  accuses jsonb := '[]'::jsonb;
  insere boolean;
begin
  if moi is null then raise exception 'non connecté' using errcode = '28000'; end if;
  if jsonb_typeof(lot) <> 'array' or jsonb_array_length(lot) > 50 then raise exception 'lot invalide'; end if;

  for element in select * from jsonb_array_elements(lot) loop
    begin
      -- 1. Empreinte : le texte reçu doit être celui qui a été haché sur le téléphone.
      if element->>'empreinte' is null
         or encode(sha256(convert_to(element->>'charge', 'UTF8')), 'hex') <> element->>'empreinte' then
        accuses := accuses || jsonb_build_object('id', coalesce((element->>'charge')::jsonb->>'id', '?'), 'status', 'rejected', 'reason', 'checksum');
        continue;
      end if;
      charge := (element->>'charge')::jsonb;
      fiche_id := (charge->>'id')::uuid;

      -- 2. Enquête attribuée à cet enquêteur (l'investigateur peut tout envoyer).
      select * into e from public.enquetes where id = (charge->>'surveyId')::uuid;
      if not found then
        accuses := accuses || jsonb_build_object('id', fiche_id, 'status', 'rejected', 'reason', 'unknown_survey');
        continue;
      end if;
      select role into role_membre from public.membres
        where organisation_id = e.organisation_id and user_id = moi and actif;
      if role_membre is null
         or (role_membre <> 'investigateur'
             and not exists (select 1 from public.attributions a where a.enquete_id = e.id and a.enqueteur_id = moi)) then
        accuses := accuses || jsonb_build_object('id', fiche_id, 'status', 'rejected', 'reason', 'not_assigned');
        continue;
      end if;

      -- 3. Rien n'est perdu : version inconnue ou enquête fermée → « à vérifier ».
      issues := coalesce(element->'problemes', '[]'::jsonb);
      if jsonb_typeof(issues) <> 'array' then issues := '[]'::jsonb; end if;
      select id into f_id from public.formulaires
        where enquete_id = e.id and version = (charge->>'version')::int and publie;
      if f_id is null then
        issues := issues || '[{"question": "_form_version", "issue": "unknown_version"}]'::jsonb;
        select id into f_id from public.formulaires where enquete_id = e.id and publie order by version desc limit 1;
        if f_id is null then
          accuses := accuses || jsonb_build_object('id', fiche_id, 'status', 'rejected', 'reason', 'not_published');
          continue;
        end if;
      end if;
      if e.statut = 'fermee' then
        issues := issues || '[{"question": "_survey", "issue": "survey_closed"}]'::jsonb;
      end if;

      -- 4. Écriture idempotente : même id + même empreinte = déjà reçue.
      insert into public.fiches (id, organisation_id, formulaire_id, enqueteur_id, enquete_id, version, empreinte,
                                 donnees, debut_le, saisie_le, statut, problemes)
      values (fiche_id, e.organisation_id, f_id, moi, e.id, (charge->>'version')::int, element->>'empreinte',
              charge->'answers', (charge->>'startedAt')::timestamptz, (charge->>'completedAt')::timestamptz,
              case when jsonb_array_length(issues) > 0 then 'a_verifier'::public.statut_fiche else 'conforme' end, issues)
      on conflict (id) do nothing;
      get diagnostics insere = row_count;

      if insere then
        accuses := accuses || jsonb_build_object('id', fiche_id, 'status', case when jsonb_array_length(issues) > 0 then 'review' else 'stored' end);
      else
        select empreinte, enqueteur_id into existante from public.fiches where id = fiche_id;
        if existante.empreinte = element->>'empreinte' and existante.enqueteur_id = moi then
          accuses := accuses || jsonb_build_object('id', fiche_id, 'status', 'duplicate');
        else
          accuses := accuses || jsonb_build_object('id', fiche_id, 'status', 'rejected', 'reason', 'conflict');
        end if;
      end if;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
                   or invalid_parameter_value or numeric_value_out_of_range then
      accuses := accuses || jsonb_build_object('id', '?', 'status', 'rejected', 'reason', 'malformed');
    end;
  end loop;
  return accuses;
end;
$$;

revoke all on function public.recevoir_fiches(jsonb) from public;
grant execute on function public.recevoir_fiches(jsonb) to authenticated;

-- L'enquêteur n'insère plus directement : tout passe par recevoir_fiches (empreinte vérifiée).
drop policy "fiches envoyees par enqueteur" on public.fiches;
create policy "fiches inserees par investigateur" on public.fiches
  for insert to authenticated with check (public.mon_role(organisation_id) = 'investigateur');

-- ——— Sécurité par ligne

alter table public.enquetes enable row level security;
alter table public.attributions enable row level security;

-- Enquêtes : l'investigateur gère ; contrôleur et superviseur lisent ;
-- l'enquêteur ne voit que celles qui lui sont attribuées et publiées.
create policy "enquetes lues" on public.enquetes
  for select using (
    public.mon_role(organisation_id) in ('investigateur', 'controleur', 'superviseur')
    or (statut <> 'brouillon' and exists (
      select 1 from public.attributions a where a.enquete_id = enquetes.id and a.enqueteur_id = auth.uid()
    ) and public.mon_role(organisation_id) = 'enqueteur')
  );
create policy "enquetes gerees par investigateur" on public.enquetes
  for all using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');

-- Attributions : l'investigateur gère ; chaque enquêteur voit les siennes.
create policy "attributions lues" on public.attributions
  for select using (public.mon_role(organisation_id) = 'investigateur' or enqueteur_id = auth.uid());
create policy "attributions gerees par investigateur" on public.attributions
  for all using (public.mon_role(organisation_id) = 'investigateur')
  with check (public.mon_role(organisation_id) = 'investigateur');

-- Versions : l'enquêteur ne lit que celles des enquêtes qui lui sont attribuées.
drop policy "formulaires lus" on public.formulaires;
create policy "formulaires lus" on public.formulaires
  for select using (
    public.mon_role(organisation_id) in ('investigateur', 'controleur')
    or (publie and public.mon_role(organisation_id) in ('superviseur', 'investigateur'))
    or (publie and (
      enquete_id is null
      or exists (select 1 from public.attributions a where a.enquete_id = formulaires.enquete_id and a.enqueteur_id = auth.uid())
    ) and public.mon_role(organisation_id) is not null)
  );
