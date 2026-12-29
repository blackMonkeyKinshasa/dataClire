-- Compteur « Fiches pas encore importées » : l'import d'une enquête dans un projet
-- DataClira se fait dans le navigateur, sans dataset cloud ; `survey_imports` (un dataset
-- du même projet) ne le voyait donc jamais. Ici, un repère par enquête : la dernière fiche
-- reprise par un import complet. Table fermée aux clients, écrite et lue par fonctions.

create table public.survey_import_marks (
  survey_id uuid primary key references public.surveys (id) on delete cascade,
  last_seq bigint not null,
  imported_by uuid references public.profiles (id) on delete set null,
  imported_at timestamptz not null default now()
);
alter table public.survey_import_marks enable row level security;
revoke all on public.survey_import_marks from public, anon, authenticated;
grant select, insert, update, delete on public.survey_import_marks to service_role;

-- Import complet terminé : toutes les fiches jusqu'à p_submission sont reprises.
-- Le repère ne recule jamais.
create function public.mark_survey_imported(p_survey uuid, p_submission uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target bigint;
begin
  select sb.seq into target
  from public.submissions sb
  join public.surveys s on s.id = sb.survey_id
  where sb.id = p_submission and s.id = p_survey
    and public.has_org_role(s.org_id, 'researcher') and public.can_read_project(s.org_id, s.project_id);
  if target is null then
    raise exception 'Enquête ou fiche introuvable' using errcode = '42501';
  end if;
  insert into public.survey_import_marks as m (survey_id, last_seq, imported_by)
  values (p_survey, target, (select auth.uid()))
  on conflict (survey_id) do update
    set last_seq = excluded.last_seq, imported_by = excluded.imported_by, imported_at = now()
    where excluded.last_seq >= m.last_seq;
end;
$$;

-- Même calcul qu'avant, avec le plus avancé des deux repères.
create or replace function public.survey_not_imported(p_survey uuid, p_before date)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  last bigint;
begin
  select greatest(
    (select max(i.last_seq) from public.survey_imports i where i.survey_id = p_survey),
    (select m.last_seq from public.survey_import_marks m where m.survey_id = p_survey)
  ) into last;
  if last is null then
    return (select coalesce(sum(st.received), 0) from public.submission_stats st
            where st.survey_id = p_survey and (p_before is null or st.day < p_before));
  end if;
  return (select count(*) from public.submissions s
          where s.survey_id = p_survey and s.seq > last
            and (p_before is null or s.received_at < p_before::timestamptz));
end;
$$;

-- Tableau de bord : enquêtes qui ont des fiches à importer, dans les projets visibles.
create function public.org_surveys_to_import(p_org uuid)
returns table (id uuid, title text, project text, not_imported bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, rp.name, n.cnt
  from public.surveys s
  join public.research_projects rp on rp.id = s.project_id
  cross join lateral (select public.survey_not_imported(s.id, null) as cnt) n
  where s.org_id = p_org
    and public.has_org_role(p_org, 'researcher')
    and public.can_read_project(s.org_id, s.project_id)
    and n.cnt > 0
  order by n.cnt desc, s.title
  limit 100;
$$;

revoke execute on function public.mark_survey_imported(uuid, uuid), public.org_surveys_to_import(uuid) from public, anon;
grant execute on function public.mark_survey_imported(uuid, uuid), public.org_surveys_to_import(uuid) to authenticated;
