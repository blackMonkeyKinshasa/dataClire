-- Rapports de mission des superviseurs (ADR 0024, complète 0023).
--
-- Le superviseur rédige sur son téléphone, pour son supérieur (chercheur, administrateur,
-- propriétaire), un rapport de mission intermédiaire ou final : activités réalisées,
-- résultats, difficultés, recommandations. Le supérieur l'approuve ou demande des
-- compléments (motif obligatoire) ; le superviseur complète et renvoie (révision + 1).
-- Le rapport s'exporte (Word, PDF) avec la situation financière de la mission.
--
--   mission_reports : un rapport par envoi (révisions en place), écrit par les fonctions

create table public.mission_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  mission_id uuid not null,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  -- Créé par le téléphone (à chaque envoi ou renvoi) : une coupure réseau ne double rien.
  client_id uuid not null,
  kind text not null default 'interim' check (kind in ('interim', 'final')),
  period_start date not null,
  period_end date not null,
  activities text not null check (char_length(btrim(activities)) between 1 and 4000),
  results text not null default '' check (char_length(results) <= 4000),
  difficulties text not null default '' check (char_length(difficulties) <= 4000),
  recommendations text not null default '' check (char_length(recommendations) <= 4000),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'changes_requested')),
  revision integer not null default 1 check (revision between 1 and 50),
  review_note text not null default '' check (char_length(review_note) <= 2000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (agent_id, client_id),
  check (period_end >= period_start),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  foreign key (project_id, mission_id) references public.field_missions (project_id, id) on delete cascade
);
create index mission_reports_mission_idx on public.mission_reports (project_id, mission_id, submitted_at desc);
create index mission_reports_org_idx on public.mission_reports (org_id, project_id);
create index mission_reports_pending_idx on public.mission_reports (org_id, project_id) where status = 'submitted';
create index mission_reports_reviewed_by_idx on public.mission_reports (reviewed_by) where reviewed_by is not null;

alter table public.mission_reports enable row level security;
create policy mission_reports_select on public.mission_reports for select to authenticated
  using ((select public.can_manage_field(org_id, project_id)));
revoke all on public.mission_reports from anon, authenticated;
grant select on public.mission_reports to authenticated;
grant select, insert, update, delete on public.mission_reports to service_role;

-- ---------------------------------------------------------------------------
-- Téléphone : envoyer un rapport, ou le compléter et le renvoyer
-- ---------------------------------------------------------------------------
create function public.field_mission_report(
  p_client uuid,
  p_mission uuid,
  p_kind text,
  p_period_start date,
  p_period_end date,
  p_activities text,
  p_results text default '',
  p_difficulties text default '',
  p_recommendations text default '',
  p_report uuid default null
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
  r public.mission_reports%rowtype;
  v_id uuid;
  v_activities text := btrim(coalesce(p_activities, ''));
  v_results text := btrim(coalesce(p_results, ''));
  v_difficulties text := btrim(coalesce(p_difficulties, ''));
  v_recommendations text := btrim(coalesce(p_recommendations, ''));
begin
  if v_agent is null then
    raise exception 'no field access' using errcode = '42501';
  end if;
  if p_client is null then
    raise exception 'bad_report: client id required' using errcode = '22023';
  end if;
  -- Renvoi après coupure : déjà reçu.
  select id into v_id from public.mission_reports where agent_id = v_agent and client_id = p_client;
  if found then
    return v_id;
  end if;
  select * into m from public.field_missions where id = p_mission;
  if not found or m.agent_id <> v_agent then
    raise exception 'mission not found' using errcode = 'P0002';
  end if;
  if coalesce(p_kind, '') not in ('interim', 'final') then
    raise exception 'bad_report: kind' using errcode = '22023';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start
     or p_period_start < m.starts_on - 30 or p_period_end > current_date + 1 then
    raise exception 'bad_report: period' using errcode = '22023';
  end if;
  if char_length(v_activities) not between 1 and 4000 or char_length(v_results) > 4000
     or char_length(v_difficulties) > 4000 or char_length(v_recommendations) > 4000 then
    raise exception 'bad_report: text' using errcode = '22023';
  end if;
  if p_report is not null then
    select * into r from public.mission_reports where id = p_report for update;
    if not found or r.agent_id <> v_agent or r.mission_id <> m.id then
      raise exception 'report not found' using errcode = 'P0002';
    end if;
    if r.status <> 'changes_requested' then
      raise exception 'report_locked: only a report sent back can be changed' using errcode = '22023';
    end if;
    update public.mission_reports
      set client_id = p_client, kind = p_kind, period_start = p_period_start, period_end = p_period_end,
          activities = v_activities, results = v_results, difficulties = v_difficulties,
          recommendations = v_recommendations, status = 'submitted', revision = r.revision + 1,
          submitted_at = now()
      where id = r.id;
    v_id := r.id;
  else
    if (select count(*) from public.mission_reports where agent_id = v_agent and created_at > now() - interval '1 day') >= 20 then
      raise exception 'too_many_reports' using errcode = '54000';
    end if;
    insert into public.mission_reports (org_id, project_id, mission_id, agent_id, client_id, kind, period_start, period_end,
                                        activities, results, difficulties, recommendations)
    values (m.org_id, m.project_id, m.id, v_agent, p_client, p_kind, p_period_start, p_period_end,
            v_activities, v_results, v_difficulties, v_recommendations)
    returning id into v_id;
  end if;
  update public.field_agents set last_seen_at = now() where id = v_agent;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Supérieur : approuver ou demander des compléments
-- ---------------------------------------------------------------------------
create function public.review_mission_report(p_report uuid, p_approve boolean, p_note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r public.mission_reports%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
  v_status text := case when coalesce(p_approve, false) then 'approved' else 'changes_requested' end;
begin
  select * into r from public.mission_reports where id = p_report for update;
  if not found or not public.can_manage_field(r.org_id, r.project_id) then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
  if r.status <> 'submitted' then
    raise exception 'already_reviewed' using errcode = '22023';
  end if;
  if char_length(v_note) > 2000 then
    raise exception 'bad_note' using errcode = '22023';
  end if;
  if v_status = 'changes_requested' and v_note = '' then
    raise exception 'reason_required: say what to add or change' using errcode = '22023';
  end if;
  update public.mission_reports
    set status = v_status, review_note = v_note, reviewed_by = (select auth.uid()), reviewed_at = now()
    where id = r.id;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, payload)
  values (r.org_id, (select auth.uid()), 'budget.mission_report_' || v_status, 'mission', r.mission_id,
          jsonb_build_object('project', r.project_id, 'report', r.id, 'revision', r.revision));
  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification des supérieurs à chaque envoi (et renvoi)
-- ---------------------------------------------------------------------------
create function public.notify_mission_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if tg_op = 'UPDATE' and not (new.status = 'submitted' and old.status <> 'submitted') then
    return null;
  end if;
  select title into v_title from public.field_missions where id = new.mission_id;
  perform public.notify_org(new.org_id, 'researcher', 'budget.mission_report', new.mission_id,
    jsonb_build_object('mission', v_title, 'kind', new.kind, 'revision', new.revision), '/app/organisation', null);
  return null;
end;
$$;
create trigger notify_mission_report after insert or update of status on public.mission_reports
  for each row execute function public.notify_mission_report();

-- ---------------------------------------------------------------------------
-- Missions du téléphone : avec les rapports
-- ---------------------------------------------------------------------------
create or replace function public.field_my_missions()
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
        from public.mission_expenses e where e.mission_id = m.id), '[]'::jsonb),
      'reports', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', r.id, 'kind', r.kind, 'periodStart', r.period_start, 'periodEnd', r.period_end,
            'activities', r.activities, 'results', r.results, 'difficulties', r.difficulties,
            'recommendations', r.recommendations, 'status', r.status, 'revision', r.revision,
            'note', r.review_note, 'submittedAt', r.submitted_at
          ) order by r.submitted_at desc)
        from public.mission_reports r where r.mission_id = m.id and r.agent_id = m.agent_id), '[]'::jsonb)
    ) order by (m.status = 'open') desc, m.starts_on desc), '[]'::jsonb)
  from public.field_missions m
  join public.research_projects p on p.id = m.project_id
  left join public.surveys s on s.id = m.survey_id
  left join public.project_budgets b on b.project_id = m.project_id
  where m.agent_id = public.current_field_agent()
    and (m.status = 'open' or m.closed_at > now() - interval '90 days');
$$;

revoke execute on function
  public.field_mission_report(uuid, uuid, text, date, date, text, text, text, text, uuid),
  public.review_mission_report(uuid, boolean, text),
  public.notify_mission_report()
  from public, anon;
revoke execute on function public.notify_mission_report() from authenticated;
grant execute on function
  public.field_mission_report(uuid, uuid, text, date, date, text, text, text, text, uuid),
  public.review_mission_report(uuid, boolean, text)
  to authenticated;
