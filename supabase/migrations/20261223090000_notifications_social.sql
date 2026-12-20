-- Notifications centrales, « j'aime » et enregistrements des publications (ADR 0018).
--
-- 1. notifications : une ligne par destinataire. Écrites seulement par la base (triggers,
--    fonction interne notify) ; le destinataire les lit, les marque lues, les efface.
--    Le texte n'est pas stocké : `kind` + `data` (titre de la publication, nom de
--    l'organisation, rôle, nombre…) sont mis en mots par l'interface, dans sa langue.
--    Un événement répété sur le même sujet (j'aime, commentaires) met à jour la
--    notification non lue au lieu d'en créer une autre.
-- 2. publication_likes, publication_saves : un « j'aime » et un enregistrement par
--    personne et par publication lisible. Les compteurs passent par publication_social
--    (lisible sans compte pour les publications grand public), jamais la liste des
--    personnes.

-- ---------------------------------------------------------------------------
-- 1. Notifications
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z]+\.[a-z_]+$' and char_length(kind) <= 40),
  -- Sujet de l'événement (publication, ticket, demande de correction…) : regroupement.
  subject_id uuid,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 4096),
  link text check (link ~ '^/[A-Za-z0-9/_#?=&%.-]*$' and char_length(link) <= 300),
  actor_id uuid references public.profiles (id) on delete set null,
  count integer not null default 1 check (count >= 1),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id, kind, subject_id) where read_at is null;

-- Types coupés par la personne (préférences).
create table public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  muted text[] not null default '{}' check (cardinality(muted) <= 50),
  updated_at timestamptz not null default now()
);

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;

create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.notifications, public.notification_preferences from anon, authenticated;
grant select (id, org_id, kind, subject_id, data, link, actor_id, count, read_at, created_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;
grant select (muted, updated_at) on public.notification_preferences to authenticated;
grant select, insert, update, delete on public.notifications, public.notification_preferences to service_role;

-- Nom affiché d'une personne, pour le texte de la notification.
create function public.display_name_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.full_name), ''), 'Membre DataClira') from public.profiles p where p.id = p_user;
$$;

-- Crée (ou regroupe) une notification. Jamais appelable depuis l'API : triggers seulement.
create function public.notify(
  p_user uuid,
  p_org uuid,
  p_kind text,
  p_subject uuid,
  p_data jsonb,
  p_link text,
  p_actor uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null or p_user is not distinct from p_actor then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return;
  end if;
  if exists (select 1 from public.notification_preferences np where np.user_id = p_user and p_kind = any (np.muted)) then
    return;
  end if;
  if p_subject is not null then
    update public.notifications n
       set count = n.count + 1, data = n.data || coalesce(p_data, '{}'::jsonb), actor_id = p_actor, created_at = now()
     where n.user_id = p_user and n.kind = p_kind and n.subject_id = p_subject and n.read_at is null;
    if found then
      return;
    end if;
  end if;
  insert into public.notifications (user_id, org_id, kind, subject_id, data, link, actor_id)
  values (p_user, p_org, p_kind, p_subject, coalesce(p_data, '{}'::jsonb), p_link, p_actor);
end;
$$;

-- Toute l'organisation (à partir d'un rôle), sauf l'auteur de l'action.
create function public.notify_org(p_org uuid, p_min_role public.org_role, p_kind text, p_subject uuid, p_data jsonb, p_link text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in
    select m.user_id from public.organization_members m where m.org_id = p_org and m.role <= p_min_role
  loop
    perform public.notify(v_user, p_org, p_kind, p_subject, p_data, p_link, p_actor);
  end loop;
end;
$$;

-- Lecture : les plus récentes d'abord, avec le nombre de non lues.
create function public.unread_notification_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.notifications where user_id = (select auth.uid()) and read_at is null;
$$;

-- Marquer lues : une liste, ou toutes (p_ids nul).
create function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if p_ids is not null and cardinality(p_ids) > 500 then
    raise exception 'Trop de notifications à la fois' using errcode = '22023';
  end if;
  update public.notifications
     set read_at = now()
   where user_id = (select auth.uid()) and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Préférences : types coupés (liste fermée, pour ne pas stocker n'importe quoi).
create function public.set_notification_muted(p_kinds text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed constant text[] := array[
    'publication.comment', 'publication.reply', 'publication.like', 'publication.new', 'publication.withdrawn',
    'org.member_joined', 'org.role_changed', 'org.removed', 'org.verification',
    'support.reply', 'support.status', 'collect.query_answered'];
  v_kinds text[];
begin
  perform public.assert_support_user();
  select coalesce(array_agg(distinct k order by k), '{}') into v_kinds from unnest(coalesce(p_kinds, '{}')) k;
  if not v_kinds <@ v_allowed then
    raise exception 'Type de notification inconnu' using errcode = '22023';
  end if;
  insert into public.notification_preferences (user_id, muted, updated_at)
  values ((select auth.uid()), v_kinds, now())
  on conflict (user_id) do update set muted = excluded.muted, updated_at = now();
  return v_kinds;
end;
$$;

-- Ménage : lues depuis 90 jours, toutes au-delà d'un an.
create function public.purge_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.notifications
   where (read_at is not null and read_at < now() - interval '90 days') or created_at < now() - interval '365 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. J'aime et enregistrements
-- ---------------------------------------------------------------------------

create table public.publication_likes (
  publication_id uuid not null references public.publications (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (publication_id, user_id)
);
create index publication_likes_user_idx on public.publication_likes (user_id, created_at desc);

create table public.publication_saves (
  publication_id uuid not null references public.publications (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (publication_id, user_id)
);
create index publication_saves_user_idx on public.publication_saves (user_id, created_at desc);

alter table public.publication_likes enable row level security;
alter table public.publication_saves enable row level security;

-- Chacun ne voit que ses propres lignes ; les compteurs passent par publication_social.
create policy publication_likes_select on public.publication_likes for select to authenticated
  using (user_id = (select auth.uid()));
create policy publication_saves_select on public.publication_saves for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.publication_likes, public.publication_saves from anon, authenticated;
grant select on public.publication_likes, public.publication_saves to authenticated;
grant select, insert, update, delete on public.publication_likes, public.publication_saves to service_role;

-- Bascule « j'aime » : renvoie l'état et le total.
create function public.toggle_publication_like(p_publication uuid)
returns table (liked boolean, likes integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_recent integer;
begin
  perform public.assert_support_user();
  if not public.can_read_publication(p_publication) then
    raise exception 'Publication introuvable' using errcode = 'P0002';
  end if;
  delete from public.publication_likes l where l.publication_id = p_publication and l.user_id = v_uid;
  if found then
    liked := false;
  else
    select count(*) into v_recent from public.publication_likes l where l.user_id = v_uid and l.created_at > now() - interval '1 hour';
    if v_recent >= 300 then
      raise exception 'rate_limited: trop de « j''aime », réessayez plus tard' using errcode = '22023';
    end if;
    insert into public.publication_likes (publication_id, user_id) values (p_publication, v_uid);
    liked := true;
  end if;
  select count(*)::integer into likes from public.publication_likes l where l.publication_id = p_publication;
  return next;
end;
$$;

create function public.toggle_publication_save(p_publication uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform public.assert_support_user();
  delete from public.publication_saves s where s.publication_id = p_publication and s.user_id = v_uid;
  if found then
    return false;
  end if;
  if not public.can_read_publication(p_publication) then
    raise exception 'Publication introuvable' using errcode = 'P0002';
  end if;
  if (select count(*) from public.publication_saves s where s.user_id = v_uid) >= 1000 then
    raise exception 'Trop de publications enregistrées (1000 au plus)' using errcode = '22023';
  end if;
  insert into public.publication_saves (publication_id, user_id) values (p_publication, v_uid);
  return true;
end;
$$;

-- Compteurs et état pour l'appelant, sur les publications qu'il peut lire (100 au plus).
create function public.publication_social(p_ids uuid[])
returns table (publication_id uuid, likes integer, comments integer, liked boolean, saved boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         (select count(*)::integer from public.publication_likes l where l.publication_id = p.id),
         (select count(*)::integer from public.publication_comments c where c.publication_id = p.id),
         exists (select 1 from public.publication_likes l where l.publication_id = p.id and l.user_id = (select auth.uid())),
         exists (select 1 from public.publication_saves s where s.publication_id = p.id and s.user_id = (select auth.uid()))
    from public.publications p
   where p.id = any (p_ids[1:100]) and public.can_read_publication(p.id);
$$;

-- Mes publications enregistrées, encore lisibles.
create function public.my_saved_publications()
returns table (publication_id uuid, saved_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.publication_id, s.created_at
    from public.publication_saves s
   where s.user_id = (select auth.uid()) and public.can_read_publication(s.publication_id)
   order by s.created_at desc
   limit 500;
$$;

-- ---------------------------------------------------------------------------
-- 3. Événements → notifications
-- ---------------------------------------------------------------------------

-- Publications : commentaire, réponse.
create function public.notify_publication_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pub public.publications;
  v_parent_author uuid;
  v_data jsonb;
begin
  select * into pub from public.publications where id = new.publication_id;
  v_data := jsonb_build_object('title', pub.title, 'actor', new.author_name, 'excerpt', left(new.body, 140));
  if new.parent_id is not null then
    select author_id into v_parent_author from public.publication_comments where id = new.parent_id;
    perform public.notify(v_parent_author, pub.org_id, 'publication.reply', new.parent_id, v_data,
      '/publications/' || pub.id::text, new.author_id);
  end if;
  if pub.created_by is distinct from v_parent_author then
    perform public.notify(pub.created_by, pub.org_id, 'publication.comment', pub.id, v_data,
      '/publications/' || pub.id::text, new.author_id);
  end if;
  return null;
end;
$$;

create trigger notify_publication_comment after insert on public.publication_comments
  for each row execute function public.notify_publication_comment();

-- Publications : j'aime (regroupés : « 3 personnes aiment … »).
create function public.notify_publication_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pub public.publications;
begin
  select * into pub from public.publications where id = new.publication_id;
  perform public.notify(pub.created_by, pub.org_id, 'publication.like', pub.id,
    jsonb_build_object('title', pub.title, 'actor', public.display_name_of(new.user_id),
      'likes', (select count(*) from public.publication_likes l where l.publication_id = pub.id)),
    '/publications/' || pub.id::text, new.user_id);
  return null;
end;
$$;

create trigger notify_publication_like after insert on public.publication_likes
  for each row execute function public.notify_publication_like();

-- Publications : nouvelle publication (toute l'organisation), retrait par un admin (l'auteur).
create function public.notify_publication_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org text;
begin
  if new.status = 'published' and old.status = 'draft' then
    select name into v_org from public.organizations where id = new.org_id;
    perform public.notify_org(new.org_id, 'viewer', 'publication.new', new.id,
      jsonb_build_object('title', new.title, 'org', v_org, 'actor', public.display_name_of(new.created_by),
        'visibility', new.visibility),
      '/publications/' || new.id::text, new.created_by);
  elsif new.status = 'withdrawn' and old.status = 'published' and (select auth.uid()) is distinct from new.created_by then
    perform public.notify(new.created_by, new.org_id, 'publication.withdrawn', new.id,
      jsonb_build_object('title', new.title, 'actor', public.display_name_of((select auth.uid()))),
      '/publications', (select auth.uid()));
  end if;
  return null;
end;
$$;

create trigger notify_publication_status after update of status on public.publications
  for each row when (old.status is distinct from new.status)
  execute function public.notify_publication_status();

-- Organisation : arrivée d'un membre (admins), changement de rôle et départ (la personne).
create function public.notify_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org text;
  v_kind public.org_kind;
begin
  select name, kind into v_org, v_kind from public.organizations
   where id = case when tg_op = 'DELETE' then old.org_id else new.org_id end;
  if v_org is null or v_kind = 'personal' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    -- Le créateur de l'organisation n'est annoncé à personne.
    if new.invited_by is not null then
      perform public.notify_org(new.org_id, 'admin', 'org.member_joined', null,
        jsonb_build_object('org', v_org, 'actor', public.display_name_of(new.user_id), 'role', new.role),
        '/app/organisation', new.user_id);
    end if;
  elsif tg_op = 'UPDATE' then
    perform public.notify(new.user_id, new.org_id, 'org.role_changed', null,
      jsonb_build_object('org', v_org, 'role', new.role, 'previous', old.role, 'actor', public.display_name_of((select auth.uid()))),
      '/app/organisation', (select auth.uid()));
  else
    perform public.notify(old.user_id, null, 'org.removed', null,
      jsonb_build_object('org', v_org), '/app', (select auth.uid()));
  end if;
  return null;
end;
$$;

create trigger notify_membership_insert after insert on public.organization_members
  for each row execute function public.notify_membership();
create trigger notify_membership_role after update of role on public.organization_members
  for each row when (old.role is distinct from new.role) execute function public.notify_membership();
create trigger notify_membership_delete after delete on public.organization_members
  for each row execute function public.notify_membership();

-- Organisation : décision sur la vérification (admins).
create function public.notify_org_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org text;
begin
  if new.status not in ('approved', 'rejected', 'revoked') then
    return null;
  end if;
  select name into v_org from public.organizations where id = new.org_id;
  perform public.notify_org(new.org_id, 'admin', 'org.verification', new.id,
    jsonb_build_object('org', v_org, 'status', new.status, 'note', left(coalesce(new.review_note, ''), 200)),
    '/app/organisation', null);
  return null;
end;
$$;

create trigger notify_org_verification after update of status on public.organization_verifications
  for each row when (old.status is distinct from new.status) execute function public.notify_org_verification();

-- Assistance : réponse de l'équipe (pas les notes internes), changement d'état.
create function public.notify_support_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.support_tickets;
begin
  if not new.from_staff or new.internal then
    return null;
  end if;
  select * into t from public.support_tickets where id = new.ticket_id;
  perform public.notify(t.created_by, null, 'support.reply', t.id,
    jsonb_build_object('title', t.title, 'number', t.number), '/app/assistance', new.author_id);
  return null;
end;
$$;

create trigger notify_support_message after insert on public.support_ticket_messages
  for each row execute function public.notify_support_message();

create function public.notify_support_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not distinct from new.created_by then
    return null;
  end if;
  perform public.notify(new.created_by, null, 'support.status', new.id,
    jsonb_build_object('title', new.title, 'number', new.number, 'status', new.status), '/app/assistance', (select auth.uid()));
  return null;
end;
$$;

create trigger notify_support_status after update of status on public.support_tickets
  for each row when (old.status is distinct from new.status) execute function public.notify_support_status();

-- Collecte : l'enquêteur a répondu à une demande de correction (son auteur).
create function public.notify_query_answered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_survey text;
begin
  if new.status <> 'answered' then
    return null;
  end if;
  select title into v_survey from public.surveys where id = new.survey_id;
  perform public.notify(new.created_by, new.org_id, 'collect.query_answered', new.survey_id,
    jsonb_build_object('survey', v_survey), '/app/collect', null);
  return null;
end;
$$;

create trigger notify_query_answered after update of status on public.submission_queries
  for each row when (old.status is distinct from new.status) execute function public.notify_query_answered();

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke execute on function
  public.display_name_of(uuid),
  public.notify(uuid, uuid, text, uuid, jsonb, text, uuid),
  public.notify_org(uuid, public.org_role, text, uuid, jsonb, text, uuid),
  public.unread_notification_count(),
  public.mark_notifications_read(uuid[]),
  public.set_notification_muted(text[]),
  public.purge_notifications(),
  public.toggle_publication_like(uuid),
  public.toggle_publication_save(uuid),
  public.publication_social(uuid[]),
  public.my_saved_publications(),
  public.notify_publication_comment(),
  public.notify_publication_like(),
  public.notify_publication_status(),
  public.notify_membership(),
  public.notify_org_verification(),
  public.notify_support_message(),
  public.notify_support_status(),
  public.notify_query_answered()
  from public, anon, authenticated;

grant execute on function
  public.unread_notification_count(),
  public.mark_notifications_read(uuid[]),
  public.set_notification_muted(text[]),
  public.toggle_publication_like(uuid),
  public.toggle_publication_save(uuid),
  public.publication_social(uuid[]),
  public.my_saved_publications()
  to authenticated;
grant execute on function public.publication_social(uuid[]) to anon;
grant execute on function public.purge_notifications() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('dataclira-purge-notifications', '41 3 * * *', 'select public.purge_notifications()');
  else
    raise notice 'pg_cron absent : appeler purge_notifications() chaque jour';
  end if;
end;
$$;
