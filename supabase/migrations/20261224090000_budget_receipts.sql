-- Pièces justificatives des dépenses du budget (ADR 0017, complément).
--
-- Une dépense peut porter jusqu'à 10 pièces (facture, reçu, bon de caisse, photo) :
--   - fichiers dans le bucket PRIVÉ « budget-receipts » (PDF, JPEG, PNG, WebP ; 10 Mio),
--     chemin {org}/{projet}/{dépense}/{uuid}.{ext} ;
--   - une ligne par pièce dans expense_receipts (nom d'origine, type, taille relus du
--     stockage, jamais ceux envoyés par le navigateur) ;
--   - mêmes droits que le budget : researcher et plus, sur un projet lisible ;
--   - ajout et retrait journalisés (budget.receipt_added / budget.receipt_removed).
-- Lecture des fichiers par URL signée de courte durée, jamais par une adresse publique.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('budget-receipts', 'budget-receipts', false, 10485760,
   array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Le chemin désigne une dépense existante, que l'appelant peut gérer.
create function public.can_access_receipt_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
     and exists (
       select 1 from public.project_expenses e
        where e.org_id = split_part(p_name, '/', 1)::uuid
          and e.project_id = split_part(p_name, '/', 2)::uuid
          and e.id = split_part(p_name, '/', 3)::uuid
          and public.can_manage_field(e.org_id, e.project_id)
     );
$$;

create policy "budget_receipts_select" on storage.objects for select to authenticated
  using (bucket_id = 'budget-receipts' and public.can_access_receipt_path(name));
create policy "budget_receipts_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'budget-receipts'
              and name ~ '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$'
              and public.can_access_receipt_path(name));
create policy "budget_receipts_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'budget-receipts' and public.can_access_receipt_path(name));

create table public.expense_receipts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  expense_id uuid not null references public.project_expenses (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 160),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.research_projects (org_id, id) on delete cascade,
  check (storage_path = org_id::text || '/' || project_id::text || '/' || expense_id::text || '/' || split_part(storage_path, '/', 4))
);
create index expense_receipts_expense_idx on public.expense_receipts (expense_id, created_at);
create index expense_receipts_project_idx on public.expense_receipts (org_id, project_id);
create index expense_receipts_uploaded_by_idx on public.expense_receipts (uploaded_by);

alter table public.expense_receipts enable row level security;
create policy expense_receipts_select on public.expense_receipts for select to authenticated
  using (public.can_manage_field(org_id, project_id));

revoke all on public.expense_receipts from anon, authenticated;
grant select on public.expense_receipts to authenticated;
grant select, insert, update, delete on public.expense_receipts to service_role;

-- Enregistre une pièce déjà déposée dans le stockage.
create function public.add_expense_receipt(p_expense uuid, p_path text, p_file_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.project_expenses;
  obj storage.objects;
  v_id uuid;
  v_name text := left(btrim(regexp_replace(coalesce(p_file_name, ''), '[\x00-\x1f/\\]', '', 'g')), 160);
begin
  select * into e from public.project_expenses where id = p_expense;
  if e.id is null or not public.can_manage_field(e.org_id, e.project_id) then
    raise exception 'Dépense introuvable' using errcode = 'P0002';
  end if;
  if split_part(p_path, '/', 1) <> e.org_id::text or split_part(p_path, '/', 2) <> e.project_id::text
     or split_part(p_path, '/', 3) <> e.id::text then
    raise exception 'Pièce hors du dossier de la dépense' using errcode = '42501';
  end if;
  select * into obj from storage.objects where bucket_id = 'budget-receipts' and name = p_path;
  if obj.id is null then
    raise exception 'Fichier introuvable : déposez-le d''abord' using errcode = 'P0002';
  end if;
  if (select count(*) from public.expense_receipts r where r.expense_id = e.id) >= 10 then
    raise exception 'Dix pièces au plus par dépense' using errcode = '22023';
  end if;
  insert into public.expense_receipts (org_id, project_id, expense_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (e.org_id, e.project_id, e.id, p_path, coalesce(nullif(v_name, ''), 'piece'),
          obj.metadata ->> 'mimetype', (obj.metadata ->> 'size')::bigint, (select auth.uid()))
  returning id into v_id;
  perform public.log_audit(e.org_id, 'budget.receipt_added', 'project_expense', e.id,
    jsonb_build_object('project', e.project_id, 'file', v_name, 'size', (obj.metadata ->> 'size')::bigint));
  return v_id;
end;
$$;

-- Retire une pièce ; renvoie le chemin du fichier, que l'application supprime ensuite.
create function public.delete_expense_receipt(p_receipt uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.expense_receipts;
begin
  select * into r from public.expense_receipts where id = p_receipt;
  if r.id is null or not public.can_manage_field(r.org_id, r.project_id) then
    raise exception 'Pièce introuvable' using errcode = 'P0002';
  end if;
  delete from public.expense_receipts where id = r.id;
  perform public.log_audit(r.org_id, 'budget.receipt_removed', 'project_expense', r.expense_id,
    jsonb_build_object('project', r.project_id, 'file', r.file_name));
  return r.storage_path;
end;
$$;

revoke execute on function
  public.can_access_receipt_path(text),
  public.add_expense_receipt(uuid, text, text),
  public.delete_expense_receipt(uuid)
  from public, anon;
grant execute on function
  public.can_access_receipt_path(text),
  public.add_expense_receipt(uuid, text, text),
  public.delete_expense_receipt(uuid)
  to authenticated;
