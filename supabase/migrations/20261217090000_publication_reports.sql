-- Publications = rapports finaux en PDF, avec commentaires (ADR 0013, révision du 17/12).
--
-- 1. Une publication ne porte plus de tableau de données (CSV, Excel) : seulement le
--    rapport final, un PDF déposé dans le bucket privé « publications » sous
--    org/{org}/publications/{id}/report.pdf. Le serveur vérifie la signature %PDF-
--    avant de publier. Les publications CSV existantes sont retirées.
-- 2. Les utilisateurs connectés qui peuvent lire une publication peuvent la commenter.
--    Le nom affiché est recopié du profil par la base ; débit limité par auteur.

-- ---------------------------------------------------------------------------
-- 1. PDF seulement
-- ---------------------------------------------------------------------------

update public.publications
   set status = 'withdrawn', withdrawn_at = now()
 where status = 'published' and storage_path like '%/data.csv';
delete from public.publications where status = 'draft';

update storage.buckets
   set allowed_mime_types = array['application/pdf'], file_size_limit = 20971520
 where id = 'publications';

create or replace function public.can_upload_publication(p_name text)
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
      and p_name = 'org/' || p.org_id::text || '/publications/' || p.id::text || '/report.pdf'
      and p.status = 'draft'
      and p.created_by = (select auth.uid())
      and public.has_org_role(p.org_id, 'researcher')
  );
$$;

-- Une nouvelle publication ne peut pointer que vers un rapport PDF.
alter table public.publications
  add constraint publications_pdf_only check (status <> 'published' or storage_path like '%/report.pdf');

-- ---------------------------------------------------------------------------
-- 2. Commentaires
-- ---------------------------------------------------------------------------

create table public.publication_comments (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.publications (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Nom affiché, recopié du profil par trigger (jamais celui envoyé par le client).
  author_name text not null default '',
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index publication_comments_publication_idx on public.publication_comments (publication_id, created_at);
create index publication_comments_author_idx on public.publication_comments (author_id, created_at desc);

create function public.publication_comments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
begin
  new.created_at := now();
  new.body := btrim(new.body);
  select count(*) into v_recent
    from public.publication_comments c
   where c.author_id = new.author_id and c.created_at > now() - interval '10 minutes';
  if v_recent >= 20 then
    raise exception 'rate_limited: trop de commentaires, réessayez plus tard' using errcode = '22023';
  end if;
  select coalesce(nullif(btrim(p.full_name), ''), 'Membre DataClira')
    into new.author_name
    from public.profiles p where p.id = new.author_id;
  new.author_name := coalesce(new.author_name, 'Membre DataClira');
  return new;
end;
$$;

create trigger publication_comments_before_insert before insert on public.publication_comments
  for each row execute function public.publication_comments_before_insert();

-- Modérer : l'auteur de la publication ou un admin de son organisation.
create function public.can_moderate_publication(p_publication uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.publications p
    where p.id = p_publication
      and (p.created_by = (select auth.uid()) or public.has_org_role(p.org_id, 'admin'))
  );
$$;

alter table public.publication_comments enable row level security;

create policy publication_comments_select on public.publication_comments for select to authenticated
  using (public.can_read_publication(publication_id));
create policy publication_comments_insert on public.publication_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and public.can_read_publication(publication_id));
create policy publication_comments_delete on public.publication_comments for delete to authenticated
  using (author_id = (select auth.uid()) or public.can_moderate_publication(publication_id));

revoke all on public.publication_comments from anon, authenticated;
grant select (id, publication_id, author_id, author_name, body, created_at) on public.publication_comments to authenticated;
grant insert (publication_id, body) on public.publication_comments to authenticated;
grant delete on public.publication_comments to authenticated;
grant select, insert, update, delete on public.publication_comments to service_role;

revoke execute on function
  public.publication_comments_before_insert(),
  public.can_moderate_publication(uuid)
  from public, anon, authenticated;
grant execute on function public.can_moderate_publication(uuid) to authenticated;
