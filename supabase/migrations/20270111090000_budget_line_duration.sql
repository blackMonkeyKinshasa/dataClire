-- Prévision en nombre et en durée : 12 enquêteurs × 20 jours × 15 $ (ADR 0017).
-- `quantity` reste le total qui multiplie le coût unitaire (12 × 20 = 240) : montants,
-- rapports et lignes existantes ne changent pas. Sans durée, les trois colonnes sont nulles.
alter table public.budget_lines
  add column units numeric(12, 2),
  add column duration numeric(8, 2),
  add column duration_unit text,
  add constraint budget_lines_duration_check check (
    (units is null and duration is null and duration_unit is null)
    or (
      units is not null and duration is not null and duration_unit is not null
      and units > 0 and duration > 0 and duration_unit in ('day', 'week', 'month')
      and quantity = round(units * duration, 2)
    )
  );
grant insert (units, duration, duration_unit), update (units, duration, duration_unit) on public.budget_lines to authenticated;
