-- DataClira — schéma PostgreSQL / Supabase
-- Auth DataClira = email + OTP (pas de mot de passe, pas Google).
-- Dashboard : Authentication → Providers → Email ON.
-- Authentication → Email Templates → Magic Link : coller {{ .Token }}
-- (sinon l'email n'envoie qu'un lien, pas le code à 6 chiffres).
-- Site URL : http://localhost:3000
-- Redirect URLs : http://localhost:3000/**
-- Coller ensuite ce script dans l'éditeur SQL.

create extension if not exists "pgcrypto";

create type public.plan_id as enum ('free', 'pro', 'team');
create type public.billing_interval as enum ('monthly', 'annual');
create type public.subscription_status as enum ('active', 'trialing', 'past_due', 'canceled', 'expired');
create type public.variable_type as enum ('numeric', 'categorical', 'text', 'date', 'id', 'binary');
create type public.data_source as enum ('csv', 'xlsx', 'kobo', 'odk', 'redcap', 'qualtrics', 'sample');

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text,
  institution text,
  country text,
  discipline text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  plan public.plan_id not null default 'free',
  interval public.billing_interval not null default 'monthly',
  status public.subscription_status not null default 'active',
  seats integer not null default 1,
  stripe_customer_id text,
  stripe_subscription_id text,
  flutterwave_tx_ref text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  provider text not null default 'stripe',
  provider_invoice_id text,
  amount_cents integer not null default 0,
  currency text not null default 'eur',
  status text not null default 'paid',
  hosted_invoice_url text,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  name text not null,
  discipline text,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.datasets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  source public.data_source not null default 'csv',
  original_filename text,
  storage_path text,
  row_count integer not null default 0,
  column_count integer not null default 0,
  raw_payload jsonb not null default '[]'::jsonb,
  clean_payload jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table public.codebooks (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.datasets (id) on delete cascade,
  variables jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.cleaning_rules (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.datasets (id) on delete cascade,
  name text not null,
  kind text not null,
  target_var text not null,
  action text not null,
  params jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null,
  action text not null,
  details text,
  created_at timestamptz not null default now()
);

create table public.export_history (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null,
  format text not null,
  filename text not null,
  rows integer,
  storage_path text,
  created_at timestamptz not null default now()
);

alter table public.users enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.projects enable row level security;
alter table public.datasets enable row level security;
alter table public.codebooks enable row level security;
alter table public.cleaning_rules enable row level security;
alter table public.audit_logs enable row level security;
alter table public.export_history enable row level security;

create policy "own profile" on public.users
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "own subscription" on public.subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own invoices" on public.invoices
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own projects" on public.projects
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own datasets" on public.datasets
  for all using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

create policy "own codebooks" on public.codebooks
  for all using (
    exists (
      select 1 from public.datasets d
      join public.projects p on p.id = d.project_id
      where d.id = dataset_id and p.user_id = auth.uid()
    )
  );

create policy "own rules" on public.cleaning_rules
  for all using (
    exists (
      select 1 from public.datasets d
      join public.projects p on p.id = d.project_id
      where d.id = dataset_id and p.user_id = auth.uid()
    )
  );

create policy "own audit" on public.audit_logs
  for all using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

create policy "own exports" on public.export_history
  for all using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, email, full_name, institution)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'institution'
  );
  insert into public.subscriptions (user_id, plan, status)
  values (new.id, 'free', 'active');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Connexions KoboToolbox / ODK Central : coller ensuite supabase/connexions.sql
-- (identifiants chiffrés, RLS, synchro incrémentale).
