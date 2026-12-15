-- Publications de travaux de recherche (ADR 0013).
--
-- Un membre (researcher et plus) publie un instantané de la base nettoyée d'un projet :
--   - visibilité « internal » : membres de son organisation ; « public » : tout le monde,
--     sans compte, SEULEMENT si au moins 90 % des cellules sont remplies après nettoyage ;
--   - accès « read » (lecture seule, aucun fichier remis) ou « read_download ».
--
-- Le passage au statut « published » et la complétude sont écrits par le serveur
-- (route /api/publications/{id}/publish, service_role) après recalcul sur le fichier
-- déposé : le navigateur ne peut ni choisir la complétude ni publier lui-même.
-- Le fichier (CSV) est dans le bucket privé « publications » ; la lecture passe par les
-- routes de l'application (pages de lignes sans cache, téléchargement si autorisé).

create type public.publication_visibility as enum ('internal', 'public');
create type public.publication_access as enum ('read', 'read_download');
create type public.publication_status as enum ('draft', 'published', 'withdrawn');

create table public.publications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Nom affiché de l'éditeur (organisation, ou nom de l'auteur pour un espace
  -- personnel) : recopié par trigger, lisible sans compte.
  publisher text not null default '',
  title text not null check (char_length(btrim(title)) between 3 and 200),
  summary text not null default '' check (char_length(summary) <= 5000),
  authors text not null default '' check (char_length(authors) <= 500),
  discipline text check (char_length(discipline) <= 100),
  visibility public.publication_visibility not null,
  access public.publication_access not null default 'read',
  status public.publication_status not null default 'draft',
  -- Dictionnaire des variables (nom, libellé, type, unité, codes manquants).
  codebook jsonb not null default '[]'::jsonb
    check (jsonb_typeof(codebook) = 'array' and pg_column_size(codebook) < 1048576),
  -- Écrits par le serveur à la publication.
  row_count bigint check (row_count >= 0),
  column_count integer check (column_count >= 0),
  completeness numeric(5, 2) check (completeness between 0 and 100),
  column_completeness jsonb check (pg_column_size(column_completeness) < 262144),
  storage_path text check (storage_path like 'org/%/publications/%'),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  withdrawn_at timestamptz,
  check (status <> 'published' or (published_at is not null and completeness is not null and storage_path is not null)),
  -- Règle des 90 % : vérifiée par la base, quel que soit l'auteur de l'écriture.
  check (status <> 'published' or visibility <> 'public' or completeness >= 90)
);
create index publications_listing_idx on public.publications (visibility, published_at desc) where status = 'published';
create index publications_org_idx on public.publications (org_id, created_at desc);
create index publications_author_idx on public.publications (created_by, created_at desc);

-- Nom de l'éditeur : jamais celui envoyé par le client.
create function public.publications_publisher()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select case when o.kind = 'personal'
              then coalesce(nullif(btrim(p.full_name), ''), 'DataClira')
              else o.name end
    into new.publisher
  from public.organizations o
  left join public.profiles p on p.id = new.created_by
  where o.id = new.org_id;
  return new;
end;
$$;

create trigger publications_publisher before insert on public.publications
  for each row execute function public.publications_publisher();

-- Une publication ne change pas d'organisation ; une fois publiée, son contenu est figé
-- (seuls le retrait et, côté serveur, la publication elle-même la modifient).
create function public.publications_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.org_id is distinct from old.org_id or new.created_by is distinct from old.created_by then
    raise exception 'Publication : organisation et auteur non modifiables' using errcode = '22023';
  end if;
  if old.status <> 'draft'
     and (new.title, new.summary, new.authors, new.discipline, new.codebook, new.storage_path,
          new.row_count, new.column_count, new.completeness)
         is distinct from
         (old.title, old.summary, old.authors, old.discipline, old.codebook, old.storage_path,
          old.row_count, old.column_count, old.completeness) then
    raise exception 'Publication déjà publiée : contenu figé (publier une nouvelle version)' using errcode = '42501';
  end if;
  if old.status = 'withdrawn' and new.status <> 'withdrawn' then
    raise exception 'Publication retirée : définitif' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger publications_guard before update on public.publications
  for each row execute function public.publications_guard();

-- Retirer une publication : son auteur, ou un admin de l'organisation.
create function public.withdraw_publication(p_publication uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pub public.publications;
begin
  select * into pub from public.publications where id = p_publication for update;
  if pub.id is null
     or not (pub.created_by = (select auth.uid()) or public.has_org_role(pub.org_id, 'admin')) then
    raise exception 'Publication introuvable' using errcode = 'P0002';
  end if;
  if pub.status = 'withdrawn' then
    return;
  end if;
  update public.publications set status = 'withdrawn', withdrawn_at = now() where id = pub.id;
  perform public.log_audit(pub.org_id, 'publication.withdrawn', 'publication', pub.id,
    jsonb_build_object('visibility', pub.visibility));
end;
$$;

-- Lecture d'une publication par l'appelant (sans compte : publique seulement).
create function public.can_read_publication(p_publication uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.publications p
    where p.id = p_publication and p.status = 'published'
      and (p.visibility = 'public' or public.has_org_role(p.org_id, 'viewer'))
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.publications enable row level security;

create policy publications_select_public on public.publications for select to anon, authenticated
  using (status = 'published' and visibility = 'public');
create policy publications_select_members on public.publications for select to authenticated
  using ((status = 'published' and public.has_org_role(org_id, 'viewer'))
         or created_by = (select auth.uid())
         or public.has_org_role(org_id, 'admin'));
create policy publications_insert on public.publications for insert to authenticated
  with check (public.has_org_role(org_id, 'researcher') and created_by = (select auth.uid()) and status = 'draft');
-- Brouillon : modifiable par son auteur (titre, résumé, visibilité, accès).
create policy publications_update_draft on public.publications for update to authenticated
  using (status = 'draft' and created_by = (select auth.uid()) and public.has_org_role(org_id, 'researcher'))
  with check (status = 'draft' and created_by = (select auth.uid()));
create policy publications_delete on public.publications for delete to authenticated
  using ((status = 'draft' and created_by = (select auth.uid())) or public.has_org_role(org_id, 'admin'));

revoke all on public.publications from anon, authenticated;
grant select (id, org_id, publisher, title, summary, authors, discipline, visibility, access, status, codebook,
  row_count, column_count, completeness, column_completeness, created_at, published_at, withdrawn_at)
  on public.publications to anon;
grant select (id, org_id, publisher, title, summary, authors, discipline, visibility, access, status, codebook,
  row_count, column_count, completeness, column_completeness, created_by, created_at, published_at, withdrawn_at)
  on public.publications to authenticated;
grant insert (id, org_id, title, summary, authors, discipline, visibility, access, codebook, created_by)
  on public.publications to authenticated;
grant update (title, summary, authors, discipline, visibility, access, codebook) on public.publications to authenticated;
grant delete on public.publications to authenticated;
grant select, insert, update, delete on public.publications to service_role;

revoke execute on function
  public.publications_publisher(),
  public.publications_guard(),
  public.withdraw_publication(uuid),
  public.can_read_publication(uuid)
  from public, anon, authenticated;
grant execute on function public.withdraw_publication(uuid), public.can_read_publication(uuid) to authenticated;
grant execute on function public.can_read_publication(uuid) to anon;

-- ---------------------------------------------------------------------------
-- Stockage : org/{org}/publications/{publication}/data.csv
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('publications', 'publications', false, 20971520, array['text/csv'])
on conflict (id) do nothing;

-- Dépôt du fichier : l'auteur, pour son brouillon, au chemin exact attendu.
create function public.can_upload_publication(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.publications p
    where split_part(p_name, '/', 3) = 'publications'
      and split_part(p_name, '/', 4) = p.id::text
      and p_name = 'org/' || p.org_id::text || '/publications/' || p.id::text || '/data.csv'
      and p.status = 'draft'
      and p.created_by = (select auth.uid())
      and public.has_org_role(p.org_id, 'researcher')
  );
$$;

revoke execute on function public.can_upload_publication(text) from public, anon;
grant execute on function public.can_upload_publication(text) to authenticated;

-- Pas de lecture directe par les lecteurs : les routes de l'application lisent le fichier
-- (service_role) après contrôle des droits, et ne le remettent entier que si
-- l'accès est « read_download ». Seul l'auteur voit le fichier de son brouillon : l'API
-- de stockage relit la ligne qu'elle vient d'insérer (INSERT … RETURNING), ce qui exige
-- une politique de lecture. Une fois publié, plus aucun client ne le lit directement.
create policy "publications_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'publications' and public.can_upload_publication(name));
create policy "publications_select_draft" on storage.objects for select to authenticated
  using (bucket_id = 'publications' and public.can_upload_publication(name));
create policy "publications_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'publications' and public.has_org_role(public.storage_org_id(name), 'admin'));
