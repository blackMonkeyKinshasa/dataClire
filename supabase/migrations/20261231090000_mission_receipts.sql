-- Photo du reçu des dépenses de mission (ADR 0025).
--
-- Le superviseur photographie le reçu depuis son téléphone, même hors réseau : la photo
-- (JPEG réduit sur le téléphone) part après la dépense, puis `field_mission_expense_receipt`
-- la rattache. Le chercheur la voit avant d'accepter ; à l'acceptation, l'application la
-- copie parmi les pièces justificatives de la dépense du projet (expense_receipts).
--
--   - bucket PRIVÉ « mission-receipts » (JPEG seulement, 5 Mio), chemin {agent}/{client}.jpg,
--     où {client} est l'identifiant de la dépense créé par le téléphone ;
--   - le téléphone dépose (ou retire) la photo d'une de ses dépenses encore à examiner ;
--   - lecture : le superviseur pour ses dépenses, les chercheurs du projet pour toutes ;
--   - fichiers servis par URL signée de courte durée, jamais par une adresse publique.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('mission-receipts', 'mission-receipts', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

alter table public.mission_expenses
  add column receipt_path text unique,
  add column receipt_size integer check (receipt_size between 1 and 5242880),
  add constraint mission_expenses_receipt_path_shape
    check (receipt_path is null or receipt_path = agent_id::text || '/' || client_id::text || '.jpg'),
  add constraint mission_expenses_receipt_pair check ((receipt_path is null) = (receipt_size is null));

-- Droit sur une photo : le chemin désigne une dépense du superviseur connecté (écriture :
-- seulement tant qu'elle n'est pas examinée), ou d'un projet que l'appelant gère (lecture).
create function public.can_access_mission_receipt(p_name text, p_write boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    then exists (
      select 1 from public.mission_expenses e
       where e.agent_id = split_part(p_name, '/', 1)::uuid
         and e.client_id = left(split_part(p_name, '/', 2), 36)::uuid
         and ((e.agent_id = public.current_field_agent() and (not p_write or e.status = 'submitted'))
              or (not p_write and public.can_manage_field(e.org_id, e.project_id)))
    )
    else false
  end;
$$;

create policy "mission_receipts_select" on storage.objects for select to authenticated
  using (bucket_id = 'mission-receipts' and public.can_access_mission_receipt(name, false));
create policy "mission_receipts_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'mission-receipts' and public.can_access_mission_receipt(name, true));
create policy "mission_receipts_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'mission-receipts' and public.can_access_mission_receipt(name, true));

-- Rattache la photo déposée à la dépense (renvoi sans effet).
create function public.field_mission_expense_receipt(p_client uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agent uuid := public.current_field_agent();
  e public.mission_expenses%rowtype;
  v_path text;
  v_size bigint;
begin
  if v_agent is null then
    raise exception 'no field access' using errcode = '42501';
  end if;
  select * into e from public.mission_expenses where agent_id = v_agent and client_id = p_client for update;
  if not found then
    raise exception 'expense not found' using errcode = 'P0002';
  end if;
  v_path := v_agent::text || '/' || p_client::text || '.jpg';
  if e.receipt_path = v_path then
    return 'attached';
  end if;
  if e.status <> 'submitted' then
    raise exception 'already_reviewed' using errcode = '22023';
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'mission-receipts' and o.name = v_path;
  if v_size is null then
    raise exception 'receipt_missing: upload the photo first' using errcode = 'P0002';
  end if;
  if v_size not between 1 and 5242880 then
    raise exception 'receipt_too_large' using errcode = '22023';
  end if;
  update public.mission_expenses set receipt_path = v_path, receipt_size = v_size where id = e.id;
  return 'attached';
end;
$$;

-- Téléphone : `hasReceipt` sur chaque dépense (le reste est inchangé, ADR 0023 et 0024).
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
            'amount', e.amount, 'payee', e.payee, 'status', e.status, 'note', e.review_note, 'createdAt', e.created_at,
            'hasReceipt', e.receipt_path is not null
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
  public.can_access_mission_receipt(text, boolean),
  public.field_mission_expense_receipt(uuid)
  from public, anon;
grant execute on function
  public.can_access_mission_receipt(text, boolean),
  public.field_mission_expense_receipt(uuid)
  to authenticated;
