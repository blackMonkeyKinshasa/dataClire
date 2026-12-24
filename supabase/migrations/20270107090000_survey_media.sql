-- Fichiers joints des fiches (ADR 0034) : photo, signature, dessin, photo annotée,
-- son, vidéo, fichier — comme les questions `image`, `audio`, `video`, `file` d'ODK / Kobo.
--
-- La réponse d'une question à fichier est le NOM du fichier (« {uuid}.{ext} »), couvert
-- par l'empreinte de la fiche. Le fichier part après l'accusé de la fiche :
--
--   - bucket PRIVÉ « survey-media » (50 Mio au plus, types de fichier listés) ;
--     chemin {enquête}/{fiche}/{uuid}.{ext} ;
--   - dépôt : par la personne de terrain qui a envoyé la fiche, seulement si la fiche
--     reçue désigne ce fichier, pour une question à fichier du bon type (extension
--     admise pour ce type) dans la version du questionnaire de la fiche ;
--   - jamais remplacé (pas de mise à jour) : un fichier corrigé porte un nouveau nom ;
--   - lecture : les membres qui lisent les fiches du projet (analyste et plus), et la
--     personne de terrain pour ses propres fiches ; URL signée de courte durée ;
--   - suppression : les chercheurs du projet (fiche supprimée, demande d'effacement).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('survey-media', 'survey-media', false, 52428800, array[
    'application/msword', 'application/pdf',
    'application/vnd.ms-excel',
    'application/vnd.oasis.opendocument.spreadsheet', 'application/vnd.oasis.opendocument.text',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'audio/3gpp', 'audio/aac', 'audio/amr', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm',
    'image/jpeg', 'image/png',
    'text/csv', 'text/plain',
    'video/3gpp', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

-- Extensions admises par type de question (miroir de MEDIA_RULES, lib/collect/form.ts).
create function public.media_extension_allowed(p_type text, p_ext text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'photo' then p_ext = 'jpg'
    when 'annotate' then p_ext = 'jpg'
    when 'signature' then p_ext = 'png'
    when 'drawing' then p_ext = 'png'
    when 'audio' then p_ext in ('webm', 'ogg', 'm4a', 'mp3', 'aac', 'wav', 'amr', '3gp')
    when 'video' then p_ext in ('mp4', 'webm', 'mov', '3gp')
    when 'file' then p_ext in ('pdf', 'jpg', 'png', 'txt', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'odt', 'ods')
    else false
  end;
$$;

-- Droit sur un fichier joint. p_mode : 'write' (dépôt), 'read', 'delete'.
create function public.can_access_survey_media(p_name text, p_mode text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with parts as (
    select split_part(p_name, '/', 1) as survey, split_part(p_name, '/', 2) as submission, split_part(p_name, '/', 3) as file
     where p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,4}$'
  )
  select coalesce((
    select case p_mode
      when 'read' then public.can_read_submissions(s.org_id, s.project_id)
                       or (s.agent_id is not null and s.agent_id = public.current_field_agent())
      when 'delete' then public.can_manage_field(s.org_id, s.project_id)
      when 'write' then s.agent_id is not null
                        and s.agent_id = public.current_field_agent()
                        and exists (
                          select 1
                            from public.survey_versions v,
                                 jsonb_array_elements(case when jsonb_typeof(v.definition -> 'questions') = 'array'
                                                           then v.definition -> 'questions' else '[]'::jsonb end) q
                           where v.survey_id = s.survey_id and v.version = s.version
                             and s.answers ->> (q ->> 'name') = p.file
                             and public.media_extension_allowed(q ->> 'type', split_part(p.file, '.', 2)))
      else false
    end
      from parts p
      join public.submissions s on s.id = p.submission::uuid and s.survey_id = p.survey::uuid
  ), false);
$$;

revoke all on function public.can_access_survey_media(text, text) from public, anon;
grant execute on function public.can_access_survey_media(text, text) to authenticated;

create policy "survey_media_select" on storage.objects for select to authenticated
  using (bucket_id = 'survey-media' and public.can_access_survey_media(name, 'read'));
create policy "survey_media_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'survey-media' and public.can_access_survey_media(name, 'write'));
create policy "survey_media_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'survey-media' and public.can_access_survey_media(name, 'delete'));
