-- Gestion financière des projets (ADR 0021) : financement, trésorerie, planification,
-- contrôle interne. Complète le budget de l'ADR 0017 sans rien retirer :
--   - project_budgets : période du projet, seuil d'approbation des dépenses ;
--   - funding_sources : bailleurs, conventions, contrats, fonds propres (montant accordé,
--     frais de gestion autorisés) ;
--   - funding_tranches : versements attendus (date, montant) et reçus (date, montant) ;
--   - budget_lines : source de financement et période de décaissement (plan mensuel) ;
--   - project_expenses : source de financement, statut engagée / payée, approbation ;
--   - approve_expense : approbation par un administrateur qui n'a pas saisi la dépense
--     (séparation des tâches) ; toute modification d'un montant approuvé l'annule.
-- Mêmes droits que le budget : chercheur et plus, sur un projet lisible (can_manage_field).

-- ---------------------------------------------------------------- paramètres du budget
alter table public.project_budgets
  add column starts_on date,
  add column ends_on date,
  add column approval_threshold numeric(14, 2) check (approval_threshold > 0),
  add constraint project_budgets_period_check check (ends_on is null or starts_on is null or ends_on >= starts_on);

-- ---------------------------------------------------------------- sources de financement
create table public.funding_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  kind text not null default 'grant' check (kind in ('grant', 'contract', 'own_funds', 'loan', 'in_kind', 'other')),
  reference text check (char_length(reference) <= 80),
  amount numeric(16, 2) not null check (amount > 0),
  indirect_rate numeric(5, 2) not null default 0 check (indirect_rate between 0 and 50),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, id),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade
);
create index funding_sources_project_idx on public.funding_sources (org_id, project_id);
create index funding_sources_created_by_idx on public.funding_sources (created_by);

-- Versements : prévus (expected_on, amount) puis reçus (received_on, received_amount).
create table public.funding_tranches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  funding_id uuid not null,
  label text not null default '' check (char_length(label) <= 160),
  expected_on date not null check (expected_on > date '2000-01-01'),
  amount numeric(16, 2) not null check (amount > 0),
  received_on date check (received_on > date '2000-01-01'),
  received_amount numeric(16, 2) check (received_amount > 0),
  reference text check (char_length(reference) <= 80),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((received_on is null) = (received_amount is null)),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (project_id, funding_id) references public.funding_sources (project_id, id) on delete cascade
);
create index funding_tranches_project_idx on public.funding_tranches (org_id, project_id, expected_on);
create index funding_tranches_funding_idx on public.funding_tranches (project_id, funding_id);
create index funding_tranches_created_by_idx on public.funding_tranches (created_by);

-- ---------------------------------------------------------------- prévisions et dépenses
alter table public.budget_lines
  add column funding_id uuid,
  add column starts_on date,
  add column ends_on date,
  add constraint budget_lines_period_check check (ends_on is null or starts_on is null or ends_on >= starts_on),
  add constraint budget_lines_funding_fk foreign key (project_id, funding_id)
    references public.funding_sources (project_id, id) on delete set null (funding_id);
create index budget_lines_funding_idx on public.budget_lines (project_id, funding_id);

alter table public.project_expenses
  add column funding_id uuid,
  add column status text not null default 'paid' check (status in ('committed', 'paid')),
  add column approved_by uuid references public.profiles (id) on delete set null,
  add column approved_at timestamptz,
  add constraint project_expenses_funding_fk foreign key (project_id, funding_id)
    references public.funding_sources (project_id, id) on delete set null (funding_id);
create index project_expenses_funding_idx on public.project_expenses (project_id, funding_id);
create index project_expenses_approved_by_idx on public.project_expenses (approved_by);

-- Une approbation ne vaut que pour ce qui a été approuvé : changer le montant, la
-- catégorie, la source, la date ou le libellé l'annule.
create function public.project_expenses_approval_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.approved_by := null;
    new.approved_at := null;
  elsif old.approved_at is not null and (
    new.amount is distinct from old.amount or new.category is distinct from old.category
    or new.funding_id is distinct from old.funding_id or new.spent_on is distinct from old.spent_on
    or new.label is distinct from old.label
  ) then
    new.approved_by := null;
    new.approved_at := null;
  end if;
  return new;
end;
$$;
create trigger project_expenses_approval_guard before insert or update on public.project_expenses
  for each row execute function public.project_expenses_approval_guard();

-- ---------------------------------------------------------------- journal du financement
create function public.funding_rows_guard()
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
  else
    if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.project_id <> old.project_id) then
      raise exception 'Un financement ne change pas de projet' using errcode = '22023';
    end if;
    new.updated_at := now();
    r := new;
  end if;
  action := case tg_table_name when 'funding_sources' then 'budget.funding_' else 'budget.tranche_' end
            || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end;
  if (select auth.uid()) is not null and public.has_org_role(r.org_id, 'viewer') then
    insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
    values (r.org_id, (select auth.uid()), action,
            case tg_table_name when 'funding_sources' then 'funding' else 'funding_tranche' end, r.id,
            jsonb_build_object('project', r.project_id, 'amount', (to_jsonb(r) ->> 'amount')::numeric,
                               'received', (to_jsonb(r) ->> 'received_amount')::numeric));
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger funding_sources_guard before insert or update or delete on public.funding_sources
  for each row execute function public.funding_rows_guard();
create trigger funding_tranches_guard before insert or update or delete on public.funding_tranches
  for each row execute function public.funding_rows_guard();

-- ---------------------------------------------------------------- droits
alter table public.funding_sources enable row level security;
alter table public.funding_tranches enable row level security;

create policy funding_sources_select on public.funding_sources for select to authenticated
  using ((select public.can_manage_field(org_id, project_id)));
create policy funding_sources_insert on public.funding_sources for insert to authenticated
  with check ((select public.can_manage_field(org_id, project_id)) and created_by = (select auth.uid()));
create policy funding_sources_update on public.funding_sources for update to authenticated
  using ((select public.can_manage_field(org_id, project_id))) with check ((select public.can_manage_field(org_id, project_id)));
create policy funding_sources_delete on public.funding_sources for delete to authenticated
  using ((select public.can_manage_field(org_id, project_id)));

create policy funding_tranches_select on public.funding_tranches for select to authenticated
  using ((select public.can_manage_field(org_id, project_id)));
create policy funding_tranches_insert on public.funding_tranches for insert to authenticated
  with check ((select public.can_manage_field(org_id, project_id)) and created_by = (select auth.uid()));
create policy funding_tranches_update on public.funding_tranches for update to authenticated
  using ((select public.can_manage_field(org_id, project_id))) with check ((select public.can_manage_field(org_id, project_id)));
create policy funding_tranches_delete on public.funding_tranches for delete to authenticated
  using ((select public.can_manage_field(org_id, project_id)));

revoke all on public.funding_sources, public.funding_tranches from anon, authenticated;
grant select, delete on public.funding_sources, public.funding_tranches to authenticated;
grant insert (org_id, project_id, name, kind, reference, amount, indirect_rate, notes, created_by),
  update (name, kind, reference, amount, indirect_rate, notes) on public.funding_sources to authenticated;
grant insert (org_id, project_id, funding_id, label, expected_on, amount, received_on, received_amount, reference, notes, created_by),
  update (label, expected_on, amount, received_on, received_amount, reference, notes) on public.funding_tranches to authenticated;
grant select, insert, update, delete on public.funding_sources, public.funding_tranches to service_role;

-- Nouvelles colonnes modifiables ; approved_by / approved_at passent par approve_expense.
grant insert (starts_on, ends_on, approval_threshold), update (starts_on, ends_on, approval_threshold)
  on public.project_budgets to authenticated;
grant insert (funding_id, starts_on, ends_on), update (funding_id, starts_on, ends_on) on public.budget_lines to authenticated;
grant insert (funding_id, status), update (funding_id, status) on public.project_expenses to authenticated;

-- ---------------------------------------------------------------- approbation
create function public.approve_expense(p_expense uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  e public.project_expenses;
begin
  select * into e from public.project_expenses where id = p_expense for update;
  if e.id is null or not public.can_manage_field(e.org_id, e.project_id) then
    raise exception 'Dépense introuvable' using errcode = 'P0002';
  end if;
  if not public.has_org_role(e.org_id, 'admin') then
    raise exception 'Approbation réservée aux administrateurs et propriétaires' using errcode = '42501';
  end if;
  if e.created_by = caller then
    raise exception 'Séparation des tâches : la personne qui a saisi la dépense ne peut pas l''approuver' using errcode = '42501';
  end if;
  update public.project_expenses set approved_by = caller, approved_at = now() where id = e.id;
  perform public.log_audit(e.org_id, 'budget.expense_approved', 'expense', e.id,
    jsonb_build_object('project', e.project_id, 'amount', e.amount));
end;
$$;

revoke execute on function public.approve_expense(uuid), public.funding_rows_guard(), public.project_expenses_approval_guard()
  from public, anon;
grant execute on function public.approve_expense(uuid) to authenticated;
revoke execute on function public.funding_rows_guard(), public.project_expenses_approval_guard() from authenticated;
