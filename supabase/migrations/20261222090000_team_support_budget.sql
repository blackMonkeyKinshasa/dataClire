-- Équipe, assistance, budget et pseudonymes (ADR 0017).
--
-- * change_member_roles() : changer le rôle de plusieurs membres en une fois, avec les
--   règles de change_member_role() (tout ou rien).
-- * Pseudonymes des personnes de terrain : ENQ-XXXX / SUP-XXXX, tirés au hasard à la
--   création, uniques dans le projet, jamais modifiés. Ils remplacent le nom dans les
--   données importées (colonne _enumerator), les rapports et les publications.
-- * Tickets d'assistance : tout compte peut signaler un problème, demander une
--   fonctionnalité ou un graphique ; l'équipe DataClira (double authentification) les
--   traite dans /admin.
-- * Budget par projet : prévisions et dépenses (salaires compris) dans des tables
--   distinctes des enquêtes et des fiches ; réservé aux chercheurs, administrateurs et
--   propriétaires qui voient le projet.

-- ---------------------------------------------------------------------------
-- Rôles : changement en lot
-- ---------------------------------------------------------------------------
create function public.change_member_roles(p_org uuid, p_users uuid[], p_role public.org_role)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
  current_role_value public.org_role;
  changed integer := 0;
begin
  if not public.has_org_role(p_org, 'admin') then
    raise exception 'Droits insuffisants' using errcode = '42501';
  end if;
  if p_users is null or cardinality(p_users) = 0 then
    return 0;
  end if;
  if cardinality(p_users) > 500 then
    raise exception 'Au plus 500 membres à la fois' using errcode = '22023';
  end if;
  for target in select distinct unnest(p_users) loop
    select role into current_role_value from public.organization_members where org_id = p_org and user_id = target;
    if current_role_value is distinct from p_role then
      -- Mêmes règles qu'un changement unitaire ; une erreur annule tout le lot.
      perform public.change_member_role(p_org, target, p_role);
      changed := changed + 1;
    end if;
  end loop;
  return changed;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pseudonymes des personnes de terrain
-- ---------------------------------------------------------------------------
alter table public.field_agents add column pseudonym text
  check (pseudonym ~ '^(ENQ|SUP)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$');

-- Tirage cryptographique (gen_random_uuid) : le pseudonyme ne dit rien de la personne.
-- Alphabet sans 0/O, 1/I/L : lisible au téléphone et sur papier.
create function public.new_agent_pseudonym(p_project uuid, p_role public.field_role)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  bytes bytea;
  candidate text;
  i integer;
begin
  for attempt in 1..50 loop
    bytes := uuid_send(gen_random_uuid());
    candidate := case when p_role = 'supervisor' then 'SUP-' else 'ENQ-' end;
    for i in 0..3 loop
      candidate := candidate || substr(alphabet, (get_byte(bytes, i) % 31) + 1, 1);
    end loop;
    if not exists (select 1 from public.field_agents where project_id = p_project and pseudonym = candidate) then
      return candidate;
    end if;
  end loop;
  raise exception 'Pseudonyme indisponible, réessayez' using errcode = '23505';
end;
$$;

do $$
declare
  agent record;
begin
  for agent in select id, project_id, role from public.field_agents where pseudonym is null order by created_at loop
    update public.field_agents set pseudonym = public.new_agent_pseudonym(agent.project_id, agent.role) where id = agent.id;
  end loop;
end;
$$;

alter table public.field_agents alter column pseudonym set not null;
alter table public.field_agents add constraint field_agents_pseudonym_unique unique (project_id, pseudonym);

create function public.field_agents_pseudonym_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Toujours tiré par la base : un pseudonyme choisi pourrait trahir l'identité.
    new.pseudonym := public.new_agent_pseudonym(new.project_id, new.role);
  else
    new.pseudonym := old.pseudonym;
  end if;
  return new;
end;
$$;
create trigger field_agents_pseudonym before insert or update on public.field_agents
  for each row execute function public.field_agents_pseudonym_guard();

grant select (pseudonym) on public.field_agents to authenticated;

-- Pseudonymes d'un projet pour qui lit les fiches (analyste et plus) sans voir l'équipe
-- de terrain : la correspondance avec les noms reste réservée aux chercheurs.
create function public.project_agent_pseudonyms(p_project uuid)
returns table (agent_id uuid, pseudonym text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.pseudonym
  from public.field_agents a
  where a.project_id = p_project and public.can_read_submissions(a.org_id, a.project_id);
$$;

-- ---------------------------------------------------------------------------
-- Tickets d'assistance
-- ---------------------------------------------------------------------------
create type public.support_ticket_kind as enum ('bug', 'feature', 'chart', 'question', 'account', 'other');
create type public.support_ticket_status as enum ('open', 'in_progress', 'waiting', 'resolved', 'closed');
create type public.support_ticket_priority as enum ('low', 'normal', 'high', 'urgent');

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  created_by uuid references public.profiles (id) on delete set null,
  org_id uuid references public.organizations (id) on delete set null,
  kind public.support_ticket_kind not null,
  title text not null check (char_length(btrim(title)) between 3 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  page text check (char_length(page) <= 300 and page ~ '^/[^[:space:]]*$'),
  status public.support_ticket_status not null default 'open',
  priority public.support_ticket_priority not null default 'normal',
  assigned_to uuid references public.profiles (id) on delete set null,
  awaiting_staff boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index support_tickets_created_by_idx on public.support_tickets (created_by, updated_at desc);
create index support_tickets_status_idx on public.support_tickets (status, updated_at desc);
create index support_tickets_org_idx on public.support_tickets (org_id);
create index support_tickets_assigned_idx on public.support_tickets (assigned_to);

create table public.support_ticket_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  from_staff boolean not null,
  -- Note interne de l'équipe : jamais montrée à l'auteur du ticket.
  internal boolean not null default false check (not internal or from_staff),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index support_ticket_messages_ticket_idx on public.support_ticket_messages (ticket_id, created_at);
create index support_ticket_messages_author_idx on public.support_ticket_messages (author_id);

alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;

create policy support_tickets_select on public.support_tickets for select to authenticated
  using (created_by = (select auth.uid()) or public.is_platform_admin('observer'));
create policy support_ticket_messages_select on public.support_ticket_messages for select to authenticated
  using (
    public.is_platform_admin('observer')
    or (not internal and exists (select 1 from public.support_tickets t
                                 where t.id = ticket_id and t.created_by = (select auth.uid())))
  );

revoke all on public.support_tickets, public.support_ticket_messages from anon, authenticated;
grant select on public.support_tickets, public.support_ticket_messages to authenticated;

-- Compte avec profil (pas une session anonyme d'enquêteur).
create function public.assert_support_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then
    raise exception 'Connectez-vous avec votre compte pour écrire à l''assistance' using errcode = '42501';
  end if;
  return me;
end;
$$;

create function public.create_support_ticket(
  p_kind public.support_ticket_kind,
  p_title text,
  p_body text,
  p_org uuid default null,
  p_page text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.assert_support_user();
  ticket uuid;
begin
  if p_org is not null and not public.has_org_role(p_org, 'viewer') then
    raise exception 'Organisation inconnue' using errcode = '42501';
  end if;
  if (select count(*) from public.support_tickets where created_by = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Trop de tickets aujourd''hui, réessayez demain' using errcode = '54000';
  end if;
  insert into public.support_tickets (created_by, org_id, kind, title, body, page)
  values (me, p_org, p_kind, btrim(p_title), btrim(p_body), nullif(btrim(p_page), ''))
  returning id into ticket;
  return ticket;
end;
$$;

-- Réponse de l'auteur (rouvre un ticket résolu) ou de l'équipe (note interne possible).
create function public.reply_support_ticket(p_ticket uuid, p_body text, p_internal boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.assert_support_user();
  t public.support_tickets;
  staff boolean := public.is_platform_admin('support');
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null or (t.created_by is distinct from me and not staff) then
    raise exception 'Ticket introuvable' using errcode = 'P0002';
  end if;
  if t.status = 'closed' then
    raise exception 'Ticket fermé : ouvrez-en un nouveau' using errcode = '22023';
  end if;
  if (select count(*) from public.support_ticket_messages where author_id = me and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Trop de messages, patientez un peu' using errcode = '54000';
  end if;
  -- L'auteur d'un ticket qui fait aussi partie de l'équipe répond en tant qu'auteur.
  if t.created_by = me then
    staff := false;
  end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
  values (p_ticket, me, staff, staff and coalesce(p_internal, false), btrim(p_body));
  if staff and coalesce(p_internal, false) then
    update public.support_tickets set updated_at = now() where id = p_ticket;
  elsif staff then
    update public.support_tickets
    set awaiting_staff = false, updated_at = now(),
        status = case when status = 'open' then 'in_progress'::public.support_ticket_status else status end
    where id = p_ticket;
  else
    update public.support_tickets
    set awaiting_staff = true, updated_at = now(), resolved_at = null,
        status = case when status in ('resolved', 'waiting') then 'open'::public.support_ticket_status else status end
    where id = p_ticket;
  end if;
end;
$$;

-- L'auteur ferme son ticket (problème réglé de son côté).
create function public.close_my_support_ticket(p_ticket uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.assert_support_user();
begin
  update public.support_tickets
  set status = 'closed', awaiting_staff = false, resolved_at = coalesce(resolved_at, now()), updated_at = now()
  where id = p_ticket and created_by = me and status <> 'closed';
  if not found then
    raise exception 'Ticket introuvable ou déjà fermé' using errcode = 'P0002';
  end if;
end;
$$;

-- Équipe DataClira (support et plus) : statut, priorité, responsable.
create function public.platform_update_ticket(
  p_ticket uuid,
  p_status public.support_ticket_status default null,
  p_priority public.support_ticket_priority default null,
  p_assign_to_me boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.support_tickets;
begin
  perform public.assert_platform_admin('support');
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then
    raise exception 'Ticket introuvable' using errcode = 'P0002';
  end if;
  update public.support_tickets set
    status = coalesce(p_status, status),
    priority = coalesce(p_priority, priority),
    assigned_to = case when p_assign_to_me is null then assigned_to when p_assign_to_me then (select auth.uid()) else null end,
    awaiting_staff = case when coalesce(p_status, status) in ('waiting', 'resolved', 'closed') then false else awaiting_staff end,
    resolved_at = case when coalesce(p_status, status) in ('resolved', 'closed') then coalesce(resolved_at, now()) else null end,
    updated_at = now()
  where id = p_ticket;
  insert into public.platform_audit_logs (actor_id, action, target_org_id, payload)
  values ((select auth.uid()), 'support.ticket_updated', t.org_id,
          jsonb_build_object('ticket', t.number, 'status', coalesce(p_status, t.status), 'priority', coalesce(p_priority, t.priority)));
end;
$$;

-- File de l'équipe : tickets avec auteur, organisation et nombre de messages.
create function public.platform_support_tickets(p_limit integer default 300)
returns table (
  id uuid, number bigint, kind public.support_ticket_kind, title text, body text, page text,
  status public.support_ticket_status, priority public.support_ticket_priority, awaiting_staff boolean,
  created_at timestamptz, updated_at timestamptz, resolved_at timestamptz,
  author_name text, author_email text, org_name text, assigned_name text, messages bigint,
  is_mine boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_platform_admin('observer');
  return query
  select t.id, t.number, t.kind, t.title, t.body, t.page, t.status, t.priority, t.awaiting_staff,
         t.created_at, t.updated_at, t.resolved_at,
         p.full_name, p.email, o.name, a.full_name,
         (select count(*) from public.support_ticket_messages m where m.ticket_id = t.id),
         t.created_by = (select auth.uid())
  from public.support_tickets t
  left join public.profiles p on p.id = t.created_by
  left join public.organizations o on o.id = t.org_id
  left join public.profiles a on a.id = t.assigned_to
  order by (t.status in ('resolved', 'closed')), t.awaiting_staff desc,
           case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.updated_at desc
  limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end;
$$;

-- Messages d'un ticket avec le nom de leur auteur (fil de discussion).
create function public.support_ticket_thread(p_ticket uuid)
returns table (id bigint, from_staff boolean, internal boolean, body text, created_at timestamptz, author_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  author boolean := exists (select 1 from public.support_tickets t where t.id = p_ticket and t.created_by = (select auth.uid()));
  -- L'auteur voit toujours son ticket en tant qu'auteur, même s'il fait partie de l'équipe.
  staff boolean := not author and public.is_platform_admin('observer');
begin
  if not staff and not author then
    raise exception 'Ticket introuvable' using errcode = 'P0002';
  end if;
  return query
  select m.id, m.from_staff, m.internal, m.body, m.created_at,
         -- L'auteur voit « Équipe DataClira », pas le nom de la personne qui répond.
         case when m.from_staff and not staff then null else p.full_name end
  from public.support_ticket_messages m
  left join public.profiles p on p.id = m.author_id
  where m.ticket_id = p_ticket and (staff or not m.internal)
  order by m.created_at, m.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Budget par projet
-- ---------------------------------------------------------------------------
create type public.budget_category as enum (
  'salary', 'per_diem', 'transport', 'lodging', 'equipment', 'communication',
  'supplies', 'training', 'incentives', 'fees', 'other'
);

create table public.project_budgets (
  org_id uuid not null,
  project_id uuid primary key,
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  notes text not null default '' check (char_length(notes) <= 2000),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index project_budgets_org_idx on public.project_budgets (org_id);
create index project_budgets_updated_by_idx on public.project_budgets (updated_by);

-- Prévisions : quantité × coût unitaire (ex. 12 enquêteurs × 20 jours → quantité 240).
create table public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  survey_id uuid references public.surveys (id) on delete set null,
  category public.budget_category not null,
  label text not null check (char_length(btrim(label)) between 1 and 160),
  quantity numeric(12, 2) not null default 1 check (quantity > 0),
  unit_cost numeric(14, 2) not null check (unit_cost >= 0),
  amount numeric(16, 2) generated always as (round(quantity * unit_cost, 2)) stored,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index budget_lines_project_idx on public.budget_lines (org_id, project_id);
create index budget_lines_survey_idx on public.budget_lines (survey_id);
create index budget_lines_created_by_idx on public.budget_lines (created_by);

-- Dépenses réelles. Un salaire peut viser une personne de terrain du même projet.
create table public.project_expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  survey_id uuid references public.surveys (id) on delete set null,
  line_id uuid,
  field_agent_id uuid,
  category public.budget_category not null,
  label text not null check (char_length(btrim(label)) between 1 and 160),
  amount numeric(14, 2) not null check (amount > 0),
  spent_on date not null default current_date check (spent_on > date '2000-01-01'),
  payee text check (char_length(payee) <= 160),
  reference text check (char_length(reference) <= 80),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (project_id, line_id) references public.budget_lines (project_id, id) on delete set null (line_id),
  foreign key (project_id, field_agent_id) references public.field_agents (project_id, id) on delete set null (field_agent_id)
);
create index project_expenses_project_idx on public.project_expenses (org_id, project_id, spent_on desc);
create index project_expenses_survey_idx on public.project_expenses (survey_id);
create index project_expenses_line_idx on public.project_expenses (project_id, line_id);
create index project_expenses_agent_idx on public.project_expenses (project_id, field_agent_id);
create index project_expenses_created_by_idx on public.project_expenses (created_by);

-- L'enquête rattachée doit être du même projet ; journal des montants.
create function public.budget_rows_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  action text;
  r record;
begin
  if tg_op = 'DELETE' then
    r := old;
  else
    if new.survey_id is not null and not exists (
      select 1 from public.surveys s where s.id = new.survey_id and s.project_id = new.project_id and s.org_id = new.org_id
    ) then
      raise exception 'Enquête d''un autre projet' using errcode = '22023';
    end if;
    if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.project_id <> old.project_id) then
      raise exception 'Une ligne de budget ne change pas de projet' using errcode = '22023';
    end if;
    new.updated_at := now();
    r := new;
  end if;
  action := case tg_table_name when 'project_expenses' then 'budget.expense_' else 'budget.line_' end
            || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end;
  -- Journal seulement pour un membre connecté (pas lors d'une suppression en cascade
  -- de l'organisation, faite par le service).
  if (select auth.uid()) is not null and public.has_org_role(r.org_id, 'viewer') then
    insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
    values (r.org_id, (select auth.uid()), action,
            case tg_table_name when 'project_expenses' then 'expense' else 'budget_line' end, r.id,
            jsonb_build_object('project', r.project_id, 'category', r.category, 'amount',
              coalesce((to_jsonb(r) ->> 'amount')::numeric,
                       round((to_jsonb(r) ->> 'quantity')::numeric * (to_jsonb(r) ->> 'unit_cost')::numeric, 2))));
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger budget_lines_guard before insert or update or delete on public.budget_lines
  for each row execute function public.budget_rows_guard();
create trigger project_expenses_guard before insert or update or delete on public.project_expenses
  for each row execute function public.budget_rows_guard();
create trigger project_budgets_updated_at before update on public.project_budgets
  for each row execute function public.set_updated_at();

alter table public.project_budgets enable row level security;
alter table public.budget_lines enable row level security;
alter table public.project_expenses enable row level security;

-- Chercheur et plus, sur un projet qu'il voit (même règle que l'équipe de terrain).
create policy project_budgets_select on public.project_budgets for select to authenticated
  using (public.can_manage_field(org_id, project_id));
create policy project_budgets_insert on public.project_budgets for insert to authenticated
  with check (public.can_manage_field(org_id, project_id));
create policy project_budgets_update on public.project_budgets for update to authenticated
  using (public.can_manage_field(org_id, project_id)) with check (public.can_manage_field(org_id, project_id));

create policy budget_lines_select on public.budget_lines for select to authenticated
  using (public.can_manage_field(org_id, project_id));
create policy budget_lines_insert on public.budget_lines for insert to authenticated
  with check (public.can_manage_field(org_id, project_id) and created_by = (select auth.uid()));
create policy budget_lines_update on public.budget_lines for update to authenticated
  using (public.can_manage_field(org_id, project_id)) with check (public.can_manage_field(org_id, project_id));
create policy budget_lines_delete on public.budget_lines for delete to authenticated
  using (public.can_manage_field(org_id, project_id));

create policy project_expenses_select on public.project_expenses for select to authenticated
  using (public.can_manage_field(org_id, project_id));
create policy project_expenses_insert on public.project_expenses for insert to authenticated
  with check (public.can_manage_field(org_id, project_id) and created_by = (select auth.uid()));
create policy project_expenses_update on public.project_expenses for update to authenticated
  using (public.can_manage_field(org_id, project_id)) with check (public.can_manage_field(org_id, project_id));
create policy project_expenses_delete on public.project_expenses for delete to authenticated
  using (public.can_manage_field(org_id, project_id));

revoke all on public.project_budgets, public.budget_lines, public.project_expenses from anon, authenticated;
grant select, insert (org_id, project_id, currency, notes, updated_by), update (currency, notes, updated_by)
  on public.project_budgets to authenticated;
grant select, delete on public.budget_lines, public.project_expenses to authenticated;
grant insert (org_id, project_id, survey_id, category, label, quantity, unit_cost, notes, created_by),
  update (survey_id, category, label, quantity, unit_cost, notes) on public.budget_lines to authenticated;
grant insert (org_id, project_id, survey_id, line_id, field_agent_id, category, label, amount, spent_on, payee, reference, notes, created_by),
  update (survey_id, line_id, field_agent_id, category, label, amount, spent_on, payee, reference, notes)
  on public.project_expenses to authenticated;
grant select, insert, update, delete on public.project_budgets, public.budget_lines, public.project_expenses to service_role;
grant select, insert, update, delete on public.support_tickets, public.support_ticket_messages to service_role;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------
revoke execute on function
  public.change_member_roles(uuid, uuid[], public.org_role),
  public.new_agent_pseudonym(uuid, public.field_role),
  public.field_agents_pseudonym_guard(),
  public.project_agent_pseudonyms(uuid),
  public.assert_support_user(),
  public.create_support_ticket(public.support_ticket_kind, text, text, uuid, text),
  public.reply_support_ticket(uuid, text, boolean),
  public.close_my_support_ticket(uuid),
  public.platform_update_ticket(uuid, public.support_ticket_status, public.support_ticket_priority, boolean),
  public.platform_support_tickets(integer),
  public.support_ticket_thread(uuid),
  public.budget_rows_guard()
  from public, anon;
grant execute on function
  public.change_member_roles(uuid, uuid[], public.org_role),
  public.project_agent_pseudonyms(uuid),
  public.create_support_ticket(public.support_ticket_kind, text, text, uuid, text),
  public.reply_support_ticket(uuid, text, boolean),
  public.close_my_support_ticket(uuid),
  public.platform_update_ticket(uuid, public.support_ticket_status, public.support_ticket_priority, boolean),
  public.platform_support_tickets(integer),
  public.support_ticket_thread(uuid)
  to authenticated;
revoke execute on function public.new_agent_pseudonym(uuid, public.field_role), public.assert_support_user() from authenticated;
