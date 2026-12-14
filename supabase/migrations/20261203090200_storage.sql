-- Stockage objet des données (ADR 0007, docs/DATABASE.md §6).
--
-- Chemins : org/{org_id}/projects/{project_id}/datasets/{dataset_id}/…
-- Accès décidé par les mêmes fonctions que la RLS des tables :
--   lecture   : viewer de l'organisation ET accès au projet (projets restreints) ;
--   dépôt     : researcher ;
--   suppression : admin.
-- Pas de politique UPDATE : un fichier déposé n'est jamais réécrit (RAW immuable).

insert into storage.buckets (id, name, public, file_size_limit)
values ('datasets', 'datasets', false, 314572800) -- 300 Mio, comme l'import navigateur
on conflict (id) do nothing;

-- org/{uuid}/… → uuid ; tout autre chemin → null (donc refusé).
create function public.storage_org_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) = 'org'
     and split_part(p_name, '/', 2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 2)::uuid
  end;
$$;

-- org/{uuid}/projects/{uuid}/… → uuid du projet ; sinon null.
create function public.storage_project_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 3) = 'projects'
     and split_part(p_name, '/', 4) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 4)::uuid
  end;
$$;

-- Accès à un objet : organisation, puis projet si le chemin en désigne un.
create function public.can_access_object(p_name text, p_min public.org_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(public.storage_org_id(p_name), p_min)
     and (
       public.storage_project_id(p_name) is null
       or public.can_read_project(public.storage_org_id(p_name), public.storage_project_id(p_name))
     );
$$;

revoke execute on function
  public.storage_org_id(text),
  public.storage_project_id(text),
  public.can_access_object(text, public.org_role)
  from public, anon;
grant execute on function
  public.storage_org_id(text),
  public.storage_project_id(text),
  public.can_access_object(text, public.org_role)
  to authenticated;

create policy "datasets_select" on storage.objects for select to authenticated
  using (bucket_id = 'datasets' and public.can_access_object(name, 'viewer'));

create policy "datasets_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'datasets' and public.can_access_object(name, 'researcher'));

create policy "datasets_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'datasets' and public.can_access_object(name, 'admin'));
