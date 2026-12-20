-- Missions de terrain des superviseurs (ADR 0023).
--
-- L'organisation confie à un superviseur une mission (affectation : lieu, dates, enquête)
-- avec une enveloppe budgétaire, et lui remet de l'argent (avances). Sur son téléphone, le
-- superviseur déclare ses dépenses ; le chercheur les accepte (elles deviennent alors des
-- dépenses payées du projet, imputées à la ligne et à la source de la mission) ou les
-- refuse avec un motif. À la clôture, le reliquat rendu est noté : avances − dépenses
-- acceptées − reliquat = 0 quand la mission est soldée.
--
--   field_missions    : mission, enveloppe, ligne de budget et source de financement
--   mission_advances  : argent remis au superviseur (espèces, mobile money, virement)
--   mission_expenses  : dépenses déclarées depuis le téléphone, puis acceptées ou refusées

create table public.field_missions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  agent_id uuid not null,
  survey_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  place text not null default '' check (char_length(place) <= 160),
  starts_on date not null,
  ends_on date not null,
  budget numeric(14, 2) not null check (budget > 0),
  line_id uuid,
  funding_id uuid,
  notes text not null default '' check (char_length(notes) <= 1000),
  status text not null default 'open' check (status in ('open', 'closed')),
  returned_amount numeric(14, 2) not null default 0 check (returned_amount >= 0),
  closing_note text not null default '' check (char_length(closing_note) <= 1000),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, id),
  check (ends_on >= starts_on),
  check ((status = 'closed') = (closed_at is not null)),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (org_id, agent_id) references public.field_agents (org_id, id) on delete cascade,
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete set null (survey_id),
  foreign key (project_id, line_id) references public.budget_lines (project_id, id) on delete set null (line_id),
  foreign key (project_id, funding_id) references public.funding_sources (project_id, id) on delete set null (funding_id)
);
create index field_missions_project_idx on public.field_missions (org_id, project_id, starts_on desc);
create index field_missions_agent_idx on public.field_missions (org_id, agent_id);
create index field_missions_survey_idx on public.field_missions (org_id, survey_id) where survey_id is not null;
create index field_missions_line_idx on public.field_missions (project_id, line_id) where line_id is not null;
create index field_missions_funding_idx on public.field_missions (project_id, funding_id) where funding_id is not null;
create index field_missions_created_by_idx on public.field_missions (created_by);
create index field_missions_closed_by_idx on public.field_missions (closed_by) where closed_by is not null;

create table public.mission_advances (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  mission_id uuid not null,
  amount numeric(14, 2) not null check (amount > 0),
  given_on date not null default current_date check (given_on > date '2000-01-01'),
  method text not null default 'cash' check (method in ('cash', 'mobile_money', 'bank', 'other')),
  reference text not null default '' check (char_length(reference) <= 80),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (project_id, mission_id) references public.field_missions (project_id, id) on delete cascade
);
create index mission_advances_mission_idx on public.mission_advances (project_id, mission_id);
create index mission_advances_org_idx on public.mission_advances (org_id, project_id);
create index mission_advances_created_by_idx on public.mission_advances (created_by);

create table public.mission_expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  mission_id uuid not null,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  -- Créé par le téléphone : un renvoi après coupure réseau ne double rien.
  client_id uuid not null,
  spent_on date not null check (spent_on > date '2000-01-01'),
  category public.budget_category not null,
  label text not null check (char_length(btrim(label)) between 1 and 160),
  amount numeric(14, 2) not null check (amount > 0),
  payee text not null default '' check (char_length(payee) <= 160),
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected')),
  review_note text not null default '' check (char_length(review_note) <= 1000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  -- Dépense du projet créée à l'acceptation.
  expense_id uuid references public.project_expenses (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (agent_id, client_id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (project_id, mission_id) references public.field_missions (project_id, id) on delete cascade
);
create index mission_expenses_mission_idx on public.mission_expenses (project_id, mission_id, spent_on);
create index mission_expenses_org_idx on public.mission_expenses (org_id, project_id);
create index mission_expenses_pending_idx on public.mission_expenses (org_id, project_id) where status = 'submitted';
create index mission_expenses_reviewed_by_idx on public.mission_expenses (reviewed_by) where reviewed_by is not null;
create index mission_expenses_expense_idx on public.mission_expenses (expense_id) where expense_id is not null;

-- ---------------------------------------------------------------------------
-- Garde-fous et journal
-- ---------------------------------------------------------------------------
create function public.field_missions_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  action text;
begin
  if tg_op = 'DELETE' then
    r := old;
    if exists (select 1 from public.mission_expenses e where e.mission_id = old.id and e.status = 'accepted')
       and (select auth.uid()) is not null then
      raise exception 'Mission avec des dépenses acceptées : clôturez-la au lieu de la supprimer' using errcode = '22023';
    end if;
  else
    if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.project_id <> old.project_id or new.agent_id <> old.agent_id) then
      raise exception 'Une mission ne change ni de projet ni de superviseur' using errcode = '22023';
    end if;
    if tg_op = 'INSERT' and not exists (
      select 1 from public.field_agents a
      where a.id = new.agent_id and a.org_id = new.org_id and a.role = 'supervisor' and a.revoked_at is null
    ) then
      raise exception 'Mission : superviseur actif de l''organisation requis' using errcode = '22023';
    end if;
    if new.survey_id is not null and not exists (
      select 1 from public.surveys s where s.id = new.survey_id and s.project_id = new.project_id
    ) then
      raise exception 'Enquête d''un autre projet' using errcode = '22023';
    end if;
    new.updated_at := now();
    r := new;
  end if;
  action := 'budget.mission_' || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end;
  if (select auth.uid()) is not null and public.has_org_role(r.org_id, 'viewer') then
    insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
    values (r.org_id, (select auth.uid()), action, 'mission', r.id,
            jsonb_build_object('project', r.project_id, 'agent', r.agent_id, 'budget', r.budget, 'status', r.status));
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger field_missions_guard before insert or update or delete on public.field_missions
  for each row execute function public.field_missions_guard();

-- Une avance se remet (ou s'annule) seulement sur une mission ouverte.
create function public.mission_advances_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if (select auth.uid()) is not null and exists (
    select 1 from public.field_missions m where m.id = r.mission_id and m.status = 'closed'
  ) then
    raise exception 'Mission clôturée : rouvrez-la pour changer les avances' using errcode = '22023';
  end if;
  if (select auth.uid()) is not null and public.has_org_role(r.org_id, 'viewer') then
    insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
    values (r.org_id, (select auth.uid()), 'budget.mission_advance_' || case tg_op when 'INSERT' then 'added' else 'removed' end,
            'mission', r.mission_id, jsonb_build_object('project', r.project_id, 'amount', r.amount, 'method', r.method));
  end if;
  return r;
end;
$$;
create trigger mission_advances_guard before insert or delete on public.mission_advances
  for each row execute function public.mission_advances_guard();

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
alter table public.field_missions enable row level security;
alter table public.mission_advances enable row level security;
alter table public.mission_expenses enable row level security;

create policy field_missions_select on public.field_missions for select to authenticated
  using ((select public.can_manage_field(org_id, project_id)));
create policy field_missions_insert on public.field_missions for insert to authenticated
  with check ((select public.can_manage_field(org_id, project_id)) and created_by = (select auth.uid()));
create policy field_missions_update on public.field_missions for update to authenticated
  using ((select public.can_manage_field(org_id, project_id))) with check ((select public.can_manage_field(org_id, project_id)));
create policy field_missions_delete on public.field_missions for delete to authenticated
  using ((select public.can_manage_field(org_id, project_id)));

create policy mission_advances_select on public.mission_advances for select to authenticated
  using ((select public.can_manage_field(org_id, project_id)));
create policy mission_advances_insert on public.mission_advances for insert to authenticated
  with check ((select public.can_manage_field(org_id, project_id)) and created_by = (select auth.uid()));
create policy mission_advances_delete on public.mission_advances for delete to authenticated
  using ((select public.can_manage_field(org_id, project_id)));

create policy mission_expenses_select on public.mission_expenses for select to authenticated
  using ((select public.can_manage_field(org_id, project_id)));

revoke all on public.field_missions, public.mission_advances, public.mission_expenses from anon, authenticated;
grant select, delete on public.field_missions, public.mission_advances to authenticated;
grant select on public.mission_expenses to authenticated;
grant insert (org_id, project_id, agent_id, survey_id, title, place, starts_on, ends_on, budget, line_id, funding_id, notes, created_by),
  update (survey_id, title, place, starts_on, ends_on, budget, line_id, funding_id, notes)
  on public.field_missions to authenticated;
grant insert (org_id, project_id, mission_id, amount, given_on, method, reference, created_by) on public.mission_advances to authenticated;
grant select, insert, update, delete on public.field_missions, public.mission_advances, public.mission_expenses to service_role;

-- ---------------------------------------------------------------------------
-- Chercheur : accepter / refuser une dépense, clôturer / rouvrir une mission
-- ---------------------------------------------------------------------------
create function public.review_mission_expense(p_expense uuid, p_accept boolean, p_note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e public.mission_expenses%rowtype;
  m public.field_missions%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
  v_agent text;
  v_expense uuid;
begin
  select * into e from public.mission_expenses where id = p_expense for update;
  if not found or not public.can_manage_field(e.org_id, e.project_id) then
    raise exception 'expense not found' using errcode = 'P0002';
  end if;
  select * into m from public.field_missions where id = e.mission_id;
  if e.status <> 'submitted' then
    raise exception 'already_reviewed' using errcode = '22023';
  end if;
  if m.status <> 'open' then
    raise exception 'mission_closed' using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'bad_note' using errcode = '22023';
  end if;
  if not coalesce(p_accept, false) and v_note = '' then
    raise exception 'reason_required: say why the expense is refused' using errcode = '22023';
  end if;
  if p_accept then
    select display_name into v_agent from public.field_agents where id = e.agent_id;
    insert into public.project_expenses (org_id, project_id, survey_id, line_id, field_agent_id, funding_id, category, label,
                                         amount, spent_on, payee, reference, notes, status, created_by)
    values (e.org_id, e.project_id, m.survey_id, m.line_id, e.agent_id, m.funding_id, e.category,
            left('Mission ' || m.title || ' : ' || e.label, 160), e.amount, e.spent_on, nullif(e.payee, ''),
            'MIS-' || upper(left(replace(e.id::text, '-', ''), 8)),
            left('Déclarée par ' || coalesce(v_agent, 'le superviseur') || case when v_note <> '' then ' — ' || v_note else '' end, 1000),
            'paid', (select auth.uid()))
    returning id into v_expense;
  end if;
  update public.mission_expenses
    set status = case when p_accept then 'accepted' else 'rejected' end, review_note = v_note,
        reviewed_by = (select auth.uid()), reviewed_at = now(), expense_id = v_expense
    where id = e.id;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
  values (e.org_id, (select auth.uid()), case when p_accept then 'budget.mission_expense_accepted' else 'budget.mission_expense_rejected' end,
          'mission', e.mission_id, jsonb_build_object('project', e.project_id, 'amount', e.amount, 'expense', v_expense));
  return case when p_accept then 'accepted' else 'rejected' end;
end;
$$;

create function public.close_mission(p_mission uuid, p_returned numeric default 0, p_note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.field_missions%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into m from public.field_missions where id = p_mission for update;
  if not found or not public.can_manage_field(m.org_id, m.project_id) then
    raise exception 'mission not found' using errcode = 'P0002';
  end if;
  if m.status = 'closed' then
    return 'closed';
  end if;
  if exists (select 1 from public.mission_expenses e where e.mission_id = m.id and e.status = 'submitted') then
    raise exception 'pending_expenses: review every expense before closing' using errcode = '22023';
  end if;
  if coalesce(p_returned, 0) < 0 or char_length(v_note) > 1000 then
    raise exception 'bad_closing' using errcode = '22023';
  end if;
  update public.field_missions
    set status = 'closed', returned_amount = round(coalesce(p_returned, 0), 2), closing_note = v_note,
        closed_at = now(), closed_by = (select auth.uid())
    where id = m.id;
  return 'closed';
end;
$$;

create function public.reopen_mission(p_mission uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.field_missions%rowtype;
begin
  select * into m from public.field_missions where id = p_mission for update;
  if not found or not public.can_manage_field(m.org_id, m.project_id) then
    raise exception 'mission not found' using errcode = 'P0002';
  end if;
  update public.field_missions set status = 'open', closed_at = null, closed_by = null where id = m.id;
  return 'open';
end;
$$;

-- ---------------------------------------------------------------------------
-- Téléphone du superviseur
-- ---------------------------------------------------------------------------
-- Ses missions (ouvertes, ou clôturées depuis moins de 90 jours), avec les totaux et ses
-- dépenses. Devise : celle du budget du projet.
create function public.field_my_missions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'title', m.title, 'place', m.place, 'project', p.name, 'surveyTitle', s.title,
      'startsOn', m.starts_on, 'endsOn', m.ends_on, 'budget', m.budget, 'status', m.status,
      'currency', coalesce(b.currency, 'USD'), 'returned', m.returned_amount, 'closingNote', m.closing_note,
      'advanced', coalesce((select sum(a.amount) from public.mission_advances a where a.mission_id = m.id), 0),
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', e.id, 'clientId', e.client_id, 'spentOn', e.spent_on, 'category', e.category, 'label', e.label,
            'amount', e.amount, 'payee', e.payee, 'status', e.status, 'note', e.review_note, 'createdAt', e.created_at
          ) order by e.spent_on desc, e.created_at desc)
        from public.mission_expenses e where e.mission_id = m.id), '[]'::jsonb)
    ) order by (m.status = 'open') desc, m.starts_on desc), '[]'::jsonb)
  from public.field_missions m
  join public.research_projects p on p.id = m.project_id
  left join public.surveys s on s.id = m.survey_id
  left join public.project_budgets b on b.project_id = m.project_id
  where m.agent_id = public.current_field_agent()
    and (m.status = 'open' or m.closed_at > now() - interval '90 days');
$$;

-- Déclarer une dépense de mission (envoi répété sans effet grâce à p_client).
create function public.field_mission_expense(
  p_client uuid,
  p_mission uuid,
  p_spent_on date,
  p_category public.budget_category,
  p_label text,
  p_amount numeric,
  p_payee text default ''
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agent uuid := public.current_field_agent();
  m public.field_missions%rowtype;
  v_id uuid;
  v_label text := btrim(coalesce(p_label, ''));
  v_payee text := btrim(coalesce(p_payee, ''));
begin
  if v_agent is null then
    raise exception 'no field access' using errcode = '42501';
  end if;
  if p_client is null then
    raise exception 'bad_expense: client id required' using errcode = '22023';
  end if;
  select id into v_id from public.mission_expenses where agent_id = v_agent and client_id = p_client;
  if found then
    return v_id;
  end if;
  select * into m from public.field_missions where id = p_mission;
  if not found or m.agent_id <> v_agent then
    raise exception 'mission not found' using errcode = 'P0002';
  end if;
  if m.status <> 'open' then
    raise exception 'mission_closed' using errcode = '22023';
  end if;
  if p_spent_on is null or p_spent_on > current_date + 1 or p_spent_on < m.starts_on - 30 then
    raise exception 'bad_expense: date outside the mission' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 1e12 then
    raise exception 'bad_expense: amount' using errcode = '22023';
  end if;
  if char_length(v_label) not between 1 and 160 or char_length(v_payee) > 160 then
    raise exception 'bad_expense: label' using errcode = '22023';
  end if;
  if (select count(*) from public.mission_expenses where agent_id = v_agent and created_at > now() - interval '1 day') >= 100 then
    raise exception 'too_many_expenses' using errcode = '54000';
  end if;
  insert into public.mission_expenses (org_id, project_id, mission_id, agent_id, client_id, spent_on, category, label, amount, payee)
  values (m.org_id, m.project_id, m.id, v_agent, p_client, p_spent_on, p_category, v_label, round(p_amount, 2), v_payee)
  returning id into v_id;
  update public.field_agents set last_seen_at = now() where id = v_agent;
  return v_id;
end;
$$;

-- Retirer une dépense pas encore examinée (erreur de saisie).
create function public.field_withdraw_mission_expense(p_expense uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agent uuid := public.current_field_agent();
begin
  if v_agent is null then
    raise exception 'no field access' using errcode = '42501';
  end if;
  delete from public.mission_expenses where id = p_expense and agent_id = v_agent and status = 'submitted';
  if not found then
    return 'kept';
  end if;
  return 'withdrawn';
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification des chercheurs
-- ---------------------------------------------------------------------------
create function public.notify_mission_expense()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  select title into v_title from public.field_missions where id = new.mission_id;
  perform public.notify_org(new.org_id, 'researcher', 'budget.mission_expense', new.mission_id,
    jsonb_build_object('mission', v_title), '/app/organisation', null);
  return null;
end;
$$;
create trigger notify_mission_expense after insert on public.mission_expenses
  for each row execute function public.notify_mission_expense();

revoke execute on function
  public.field_missions_guard(),
  public.mission_advances_guard(),
  public.notify_mission_expense(),
  public.review_mission_expense(uuid, boolean, text),
  public.close_mission(uuid, numeric, text),
  public.reopen_mission(uuid),
  public.field_my_missions(),
  public.field_mission_expense(uuid, uuid, date, public.budget_category, text, numeric, text),
  public.field_withdraw_mission_expense(uuid)
  from public, anon;
revoke execute on function public.field_missions_guard(), public.mission_advances_guard(), public.notify_mission_expense() from authenticated;
grant execute on function
  public.review_mission_expense(uuid, boolean, text),
  public.close_mission(uuid, numeric, text),
  public.reopen_mission(uuid),
  public.field_my_missions(),
  public.field_mission_expense(uuid, uuid, date, public.budget_category, text, numeric, text),
  public.field_withdraw_mission_expense(uuid)
  to authenticated;
