-- Collecte : écran du chercheur prévenu en direct (Supabase Realtime, « Broadcast from
-- the database », canal privé). Chaque changement d'un projet de collecte envoie un
-- simple signal sur le sujet `collect:{project_id}` : AUCUNE donnée dans le message
-- (ni réponse, ni nom, ni code). L'écran relit alors avec ses propres droits (RLS).
--
-- Lecture du canal : membres qui voient le projet (politique sur realtime.messages).
-- Une panne de Realtime ne bloque jamais une écriture : l'erreur est avalée, l'écran
-- garde sa relecture périodique.
--
-- Sans schéma realtime (Supabase local sans Docker), seules les fonctions et les
-- déclencheurs sont créés ; le signal ne part simplement pas.

create function public.collect_signal(p_project uuid, p_table text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_project is null then
    return;
  end if;
  perform realtime.send(
    jsonb_build_object('table', p_table),
    'changed',
    'collect:' || p_project::text,
    true
  );
exception when others then
  -- Realtime absent ou indisponible : la donnée est écrite quand même.
  null;
end;
$$;

create function public.collect_signal_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data record := case when tg_op = 'DELETE' then old else new end;
  project uuid;
begin
  if tg_table_name = 'survey_assignments' then
    select s.project_id into project from public.surveys s where s.id = row_data.survey_id;
  else
    project := row_data.project_id;
  end if;
  perform public.collect_signal(project, tg_table_name);
  return null;
end;
$$;

-- Un signal par instruction et par ligne écrite ; les fiches arrivent par lots de 50 au
-- plus, et l'écran regroupe les relectures.
create trigger submissions_collect_signal after insert on public.submissions
  for each row execute function public.collect_signal_trigger();
create trigger surveys_collect_signal after insert or update or delete on public.surveys
  for each row execute function public.collect_signal_trigger();
create trigger field_agents_collect_signal after insert or update or delete on public.field_agents
  for each row execute function public.collect_signal_trigger();
create trigger survey_assignments_collect_signal after insert or delete on public.survey_assignments
  for each row execute function public.collect_signal_trigger();

revoke execute on function public.collect_signal(uuid, text) from public, anon, authenticated;
revoke execute on function public.collect_signal_trigger() from public, anon, authenticated;

-- Qui peut écouter `collect:{projet}` : les membres qui voient ce projet.
do $$
begin
  if to_regclass('realtime.messages') is null then
    return;
  end if;
  execute $policy$
    create policy collect_signal_read on realtime.messages
      for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and (select realtime.topic()) like 'collect:%'
        and exists (
          select 1 from public.research_projects p
          where 'collect:' || p.id::text = (select realtime.topic())
            and public.can_read_project(p.org_id, p.id)
        )
      )
  $policy$;
end;
$$;
