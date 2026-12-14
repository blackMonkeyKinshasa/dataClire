-- Buckets de stockage par usage (ADR 0007 §stockage, docs/DATABASE.md §3.6).
--
-- | Bucket          | Contenu                                         | Taille max | Écrit par              |
-- | datasets        | fichiers de données RAW / WORKING / VALIDATED   | 300 Mio    | researcher (existant)  |
-- | exports         | exports et rapports générés (CSV, XLSX, DOCX…)  | 100 Mio    | analyst                |
-- | collect-media   | photos, sons, signatures des fiches de terrain  | 20 Mio     | enquêteur attribué     |
-- | org-assets      | logo de l'organisation (rapports)               | 2 Mio      | admin                  |
--
-- Tous privés : lecture par URL signée seulement. Pas de politique UPDATE : un fichier
-- n'est jamais réécrit (on dépose une nouvelle version). Types de fichiers et tailles
-- sont contrôlés par l'API Storage (colonnes du bucket) ; les chemins par la RLS.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('exports', 'exports', false, 104857600, array[
    'text/csv', 'text/plain', 'application/json', 'application/pdf', 'text/html',
    'application/zip',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/x-stata-dta', 'application/x-spss-sav', 'application/octet-stream']),
  ('collect-media', 'collect-media', false, 20971520, array[
    'image/jpeg', 'image/png', 'image/webp', 'image/heic',
    'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/wav',
    'application/pdf']),
  -- Pas de SVG : un SVG peut contenir du script.
  ('org-assets', 'org-assets', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- exports : org/{org}/projects/{project}/exports/{fichier}
-- ---------------------------------------------------------------------------
create policy "exports_select" on storage.objects for select to authenticated
  using (bucket_id = 'exports' and public.storage_project_id(name) is not null
         and public.can_access_object(name, 'viewer'));

create policy "exports_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'exports' and public.storage_project_id(name) is not null
              and split_part(name, '/', 5) = 'exports'
              and public.can_access_object(name, 'analyst'));

create policy "exports_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'exports' and public.can_access_object(name, 'admin'));

-- ---------------------------------------------------------------------------
-- collect-media : org/{org}/projects/{project}/surveys/{survey}/{fiche}/{fichier}
-- Déposé par le téléphone (session liée par code d'accès, ADR 0010) avant l'envoi de la
-- fiche. Le lien public n'a pas de pièces jointes (anti-abus).
-- ---------------------------------------------------------------------------

-- org/…/projects/…/surveys/{uuid}/… → uuid de l'enquête ; sinon null.
create function public.storage_survey_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 5) = 'surveys'
     and split_part(p_name, '/', 6) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and split_part(p_name, '/', 7) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and split_part(p_name, '/', 8) <> ''
     and split_part(p_name, '/', 9) = ''
    then split_part(p_name, '/', 6)::uuid
  end;
$$;

-- Dépôt d'une pièce jointe : enquête ouverte de ce projet, et soit enquêteur attribué,
-- soit membre qui gère la collecte (saisie au bureau).
create function public.can_upload_field_media(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.surveys s
    where s.id = public.storage_survey_id(p_name)
      and s.org_id = public.storage_org_id(p_name)
      and s.project_id = public.storage_project_id(p_name)
      and s.status = 'open'
      and (public.is_assigned_to(s.id) or public.can_manage_field(s.org_id, s.project_id))
  );
$$;

-- Lecture : comme les fiches brutes (analyst et plus, accès au projet).
create function public.can_read_field_media(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.storage_survey_id(p_name) is not null
     and public.can_read_submissions(public.storage_org_id(p_name), public.storage_project_id(p_name));
$$;

revoke execute on function
  public.storage_survey_id(text),
  public.can_upload_field_media(text),
  public.can_read_field_media(text)
  from public, anon;
grant execute on function
  public.storage_survey_id(text),
  public.can_upload_field_media(text),
  public.can_read_field_media(text)
  to authenticated;

create policy "collect_media_select" on storage.objects for select to authenticated
  using (bucket_id = 'collect-media' and public.can_read_field_media(name));

create policy "collect_media_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'collect-media' and public.can_upload_field_media(name));

create policy "collect_media_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'collect-media' and public.can_access_object(name, 'admin'));

-- ---------------------------------------------------------------------------
-- org-assets : org/{org}/branding/{fichier}
-- ---------------------------------------------------------------------------
create policy "org_assets_select" on storage.objects for select to authenticated
  using (bucket_id = 'org-assets' and public.has_org_role(public.storage_org_id(name), 'viewer'));

create policy "org_assets_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'org-assets' and split_part(name, '/', 3) = 'branding'
              and split_part(name, '/', 5) = ''
              and public.has_org_role(public.storage_org_id(name), 'admin'));

create policy "org_assets_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'org-assets' and public.has_org_role(public.storage_org_id(name), 'admin'));
