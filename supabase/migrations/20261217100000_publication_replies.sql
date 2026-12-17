-- Réponses aux commentaires des publications (ADR 0013, révision du 17/12).
--
-- Droit de réponse : sous un commentaire, une conversation peut s'ouvrir entre l'auteur
-- du commentaire et l'auteur de la publication (ou un admin de son organisation).
-- Un seul niveau : on répond à un commentaire, pas à une réponse (affichage compact,
-- comme sur les réseaux sociaux). `from_publisher` marque les messages de l'auteur de
-- la publication (badge « Auteur »), calculé par la base.

alter table public.publication_comments
  add column parent_id uuid references public.publication_comments (id) on delete cascade,
  add column from_publisher boolean not null default false;
create index publication_comments_parent_idx on public.publication_comments (parent_id, created_at)
  where parent_id is not null;

-- Répondre dans le fil d'un commentaire : son auteur, l'auteur de la publication, un admin.
create function public.can_reply_publication_comment(p_parent uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.publication_comments c
    where c.id = p_parent
      and c.parent_id is null
      and public.can_read_publication(c.publication_id)
      and (c.author_id = (select auth.uid()) or public.can_moderate_publication(c.publication_id))
  );
$$;

create or replace function public.publication_comments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
  v_parent public.publication_comments;
begin
  new.created_at := now();
  new.body := btrim(new.body);
  if new.parent_id is not null then
    select * into v_parent from public.publication_comments where id = new.parent_id;
    if v_parent.id is null or v_parent.publication_id <> new.publication_id or v_parent.parent_id is not null then
      raise exception 'bad_parent: on répond à un commentaire (pas à une réponse) de la même publication' using errcode = '22023';
    end if;
  end if;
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
  new.from_publisher := exists (
    select 1 from public.publications p where p.id = new.publication_id and p.created_by = new.author_id
  );
  return new;
end;
$$;

drop policy publication_comments_insert on public.publication_comments;
create policy publication_comments_insert on public.publication_comments for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.can_read_publication(publication_id)
    and (parent_id is null or public.can_reply_publication_comment(parent_id))
  );

grant select (parent_id, from_publisher) on public.publication_comments to authenticated;
grant insert (parent_id) on public.publication_comments to authenticated;

revoke execute on function public.can_reply_publication_comment(uuid) from public, anon;
grant execute on function public.can_reply_publication_comment(uuid) to authenticated;
