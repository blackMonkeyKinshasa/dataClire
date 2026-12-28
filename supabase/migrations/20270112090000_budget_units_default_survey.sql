-- Prévisions : Unité 1 (personne, forfait, litre, pièce, à côté des catégories), Unité 2
-- (pièce, forfait, à côté des jours, semaines et mois) et enquête choisie une seule fois
-- pour le budget (ADR 0017). Lignes existantes inchangées.
alter type public.budget_category add value if not exists 'person';
alter type public.budget_category add value if not exists 'lump_sum';
alter type public.budget_category add value if not exists 'litre';
alter type public.budget_category add value if not exists 'piece';

alter table public.budget_lines
  drop constraint budget_lines_duration_check,
  add constraint budget_lines_duration_check check (
    (units is null and duration is null and duration_unit is null)
    or (
      units is not null and duration is not null and duration_unit is not null
      and units > 0 and duration > 0 and duration_unit in ('day', 'week', 'month', 'piece', 'lump_sum')
      and quantity = round(units * duration, 2)
    )
  );

-- Enquête reprise d'office par les nouvelles prévisions et dépenses ; nulle = commun au projet.
alter table public.project_budgets
  add column default_survey_id uuid references public.surveys (id) on delete set null;
create index project_budgets_default_survey_idx on public.project_budgets (default_survey_id);
grant insert (default_survey_id), update (default_survey_id) on public.project_budgets to authenticated;

create function public.project_budgets_survey_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.default_survey_id is not null and not exists (
    select 1 from public.surveys s
    where s.id = new.default_survey_id and s.project_id = new.project_id and s.org_id = new.org_id
  ) then
    raise exception 'Enquête d''un autre projet' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.project_budgets_survey_guard() from public, anon, authenticated;
create trigger project_budgets_survey_guard before insert or update of default_survey_id on public.project_budgets
  for each row execute function public.project_budgets_survey_guard();
