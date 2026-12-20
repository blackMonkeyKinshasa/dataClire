-- Équipes de terrain par enquête (ADR 0019).
--
-- Une enquête peut avoir plusieurs superviseurs ; chacun encadre sa propre équipe
-- d'enquêteurs. Avant, la supervision était fixée pour tout le projet
-- (field_supervisions) : un enquêteur avait le même superviseur dans toutes les
-- enquêtes, et l'écran chercheur ne savait pas la régler.
--
-- * survey_supervisors : les superviseurs d'une enquête (personnes de terrain de rôle
--   « supervisor », actives, du même projet).
-- * survey_assignments.supervisor_id : l'équipe de l'enquêteur DANS cette enquête
--   (au plus une, nulle = « sans superviseur »). Retirer un superviseur de l'enquête
--   remet ses enquêteurs « sans superviseur », sans leur retirer l'enquête.
-- * survey_team_progress : fiches reçues par enquêteur (chercheur et plus).
-- * field_my_teams : sur le téléphone du superviseur, ses enquêtes et son équipe dans
--   chacune (nombres seulement, aucune fiche). Remplace field_progress.
-- * Les supervisions déjà saisies au niveau du projet sont reprises dans chaque enquête
--   attribuée à l'enquêteur, puis field_supervisions est supprimée.

-- ---------------------------------------------------------------------------
-- Superviseurs d'une enquête
-- ---------------------------------------------------------------------------
create table public.survey_supervisors (
  org_id uuid not null,
  survey_id uuid not null,
  agent_id uuid not null references public.field_agents (id) on delete cascade,
  assigned_by uuid default auth.uid() references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (survey_id, agent_id),
  foreign key (org_id, survey_id) references public.surveys (org_id, id) on delete cascade
);
create index survey_supervisors_agent_idx on public.survey_supervisors (agent_id);
create index survey_supervisors_assigned_by_idx on public.survey_supervisors (assigned_by);

create function public.survey_supervisors_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.surveys s
    join public.field_agents a on a.project_id = s.project_id and a.org_id = s.org_id
    where s.id = new.survey_id and s.org_id = new.org_id and a.id = new.agent_id
      and a.role = 'supervisor' and a.revoked_at is null
  ) then
    raise exception 'Équipe : superviseur actif du même projet requis' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger survey_supervisors_guard before insert or update on public.survey_supervisors
  for each row execute function public.survey_supervisors_guard();

-- ---------------------------------------------------------------------------
-- Équipe de chaque enquêteur, enquête par enquête
-- ---------------------------------------------------------------------------
alter table public.survey_assignments add column supervisor_id uuid;
alter table public.survey_assignments add constraint survey_assignments_team_fk
  foreign key (survey_id, supervisor_id) references public.survey_supervisors (survey_id, agent_id)
  on delete set null (supervisor_id);
create index survey_assignments_team_idx on public.survey_assignments (survey_id, supervisor_id);

-- Changer d'équipe n'exige pas que l'enquêteur soit encore actif (un accès retiré garde
-- son historique) ; une nouvelle attribution, elle, si.
create or replace function public.survey_assignments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.survey_id = old.survey_id and new.agent_id = old.agent_id and new.org_id = old.org_id then
    return new;
  end if;
  if not exists (
    select 1 from public.surveys s
    join public.field_agents a on a.project_id = s.project_id and a.org_id = s.org_id
    where s.id = new.survey_id and s.org_id = new.org_id and a.id = new.agent_id
      and a.role = 'enumerator' and a.revoked_at is null
  ) then
    raise exception 'Attribution : enquêteur actif du même projet requis' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
alter table public.survey_supervisors enable row level security;

create policy survey_supervisors_select on public.survey_supervisors for select to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_manage_field(s.org_id, s.project_id)));
create policy survey_supervisors_insert on public.survey_supervisors for insert to authenticated
  with check (exists (select 1 from public.surveys s
                      where s.id = survey_supervisors.survey_id and s.org_id = survey_supervisors.org_id
                        and public.can_manage_field(s.org_id, s.project_id)));
create policy survey_supervisors_delete on public.survey_supervisors for delete to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_manage_field(s.org_id, s.project_id)));

create policy survey_assignments_update on public.survey_assignments for update to authenticated
  using (exists (select 1 from public.surveys s where s.id = survey_id and public.can_manage_field(s.org_id, s.project_id)))
  with check (exists (select 1 from public.surveys s where s.id = survey_id and public.can_manage_field(s.org_id, s.project_id)));

revoke all on public.survey_supervisors from anon, authenticated;
grant select, delete on public.survey_supervisors to authenticated;
grant insert (org_id, survey_id, agent_id, assigned_by) on public.survey_supervisors to authenticated;
grant insert (supervisor_id), update (supervisor_id) on public.survey_assignments to authenticated;
grant select, insert, update, delete on public.survey_supervisors to service_role;

-- ---------------------------------------------------------------------------
-- Suivi en direct de l'écran chercheur (collect:{projet})
-- ---------------------------------------------------------------------------
create or replace function public.collect_signal_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data record := case when tg_op = 'DELETE' then old else new end;
  project uuid;
begin
  if tg_table_name in ('survey_assignments', 'survey_supervisors') then
    select s.project_id into project from public.surveys s where s.id = row_data.survey_id;
  else
    project := row_data.project_id;
  end if;
  perform public.collect_signal(project, tg_table_name);
  return null;
end;
$$;

drop trigger survey_assignments_collect_signal on public.survey_assignments;
create trigger survey_assignments_collect_signal after insert or delete or update of supervisor_id on public.survey_assignments
  for each row execute function public.collect_signal_trigger();
create trigger survey_supervisors_collect_signal after insert or delete on public.survey_supervisors
  for each row execute function public.collect_signal_trigger();

-- ---------------------------------------------------------------------------
-- Reprise des supervisions de projet
-- ---------------------------------------------------------------------------
insert into public.survey_supervisors (org_id, survey_id, agent_id, assigned_by)
select distinct sa.org_id, sa.survey_id, fs.supervisor_id, null::uuid
from public.field_supervisions fs
join public.survey_assignments sa on sa.agent_id = fs.enumerator_id
join public.field_agents sup on sup.id = fs.supervisor_id
where sup.revoked_at is null and sup.role = 'supervisor'
on conflict do nothing;

-- Un enquêteur suivi par plusieurs superviseurs dans le projet : le plus ancien encadre
-- son équipe dans chaque enquête (une équipe par enquête).
update public.survey_assignments sa
set supervisor_id = pick.supervisor_id
from (
  select distinct on (sa2.survey_id, sa2.agent_id) sa2.survey_id, sa2.agent_id, ss.agent_id as supervisor_id
  from public.survey_assignments sa2
  join public.field_supervisions fs on fs.enumerator_id = sa2.agent_id
  join public.survey_supervisors ss on ss.survey_id = sa2.survey_id and ss.agent_id = fs.supervisor_id
  join public.field_agents sup on sup.id = fs.supervisor_id
  order by sa2.survey_id, sa2.agent_id, sup.created_at
) pick
where sa.survey_id = pick.survey_id and sa.agent_id = pick.agent_id and sa.supervisor_id is null;

drop function public.field_progress();
drop table public.field_supervisions;
drop function public.field_supervisions_guard();

-- ---------------------------------------------------------------------------
-- Lecture
-- ---------------------------------------------------------------------------

-- Fiches reçues par personne de terrain pour une enquête (onglet « Équipes »).
create function public.survey_team_progress(p_survey uuid)
returns table (agent_id uuid, submissions bigint, review bigint, last_received_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.surveys;
begin
  select * into s from public.surveys where id = p_survey;
  if s.id is null or not public.can_manage_field(s.org_id, s.project_id) then
    raise exception 'Enquête introuvable' using errcode = 'P0002';
  end if;
  return query
  select sub.agent_id, count(*), count(*) filter (where sub.status = 'review'), max(sub.received_at)
  from public.submissions sub
  where sub.survey_id = p_survey and sub.agent_id is not null
  group by sub.agent_id;
end;
$$;

-- Téléphone du superviseur : ses enquêtes (hors brouillon) et son équipe dans chacune.
-- Une ligne par enquêteur de l'équipe ; une ligne sans enquêteur si l'équipe est vide.
create function public.field_my_teams()
returns table (
  survey_id uuid, survey_title text, survey_status public.survey_status,
  enumerator_id uuid, enumerator_name text, enumerator_pseudonym text, enumerator_active boolean,
  last_seen_at timestamptz, submissions bigint, last_received_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.status, e.id, e.display_name, e.pseudonym, e.revoked_at is null, e.last_seen_at,
         (select count(*) from public.submissions sub where sub.survey_id = s.id and sub.agent_id = e.id),
         (select max(sub.received_at) from public.submissions sub where sub.survey_id = s.id and sub.agent_id = e.id)
  from public.survey_supervisors ss
  join public.field_agents me on me.id = ss.agent_id
  join public.surveys s on s.id = ss.survey_id
  left join public.survey_assignments sa on sa.survey_id = ss.survey_id and sa.supervisor_id = ss.agent_id
  left join public.field_agents e on e.id = sa.agent_id
  where me.id = public.current_field_agent() and me.role = 'supervisor' and s.status <> 'draft'
  order by s.title, s.id, e.display_name;
$$;

revoke execute on function
  public.survey_supervisors_guard(),
  public.survey_team_progress(uuid),
  public.field_my_teams()
  from public, anon;
revoke execute on function public.survey_supervisors_guard() from authenticated;
grant execute on function public.survey_team_progress(uuid), public.field_my_teams() to authenticated;
