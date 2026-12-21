-- Connexion des téléphones de terrain : plus de blocage global (contrôle de sécurité, ADR 0029).
--
-- `claim_field_access` refusait tout essai dès 500 échecs en 15 minutes sur toute la
-- plateforme. Un attaquant pouvait atteindre ce plafond avec une soixantaine de sessions
-- anonymes (8 essais chacune) et bloquer la connexion de tous les enquêteurs de toutes les
-- organisations (déni de service).
--
-- Désormais :
--   - 8 échecs par session en 15 minutes (inchangé) ;
--   - 30 échecs par adresse IP en 15 minutes, l'adresse étant celle que pose le proxy de
--     Supabase (`cf-connecting-ip`, que le client ne peut pas imposer) ;
--   - plus de plafond global : un attaquant ne bloque que lui-même.
-- Deviner un code reste hors de portée : 12 caractères tirés parmi 31 (≈ 8 × 10^17).

alter table public.field_access_attempts add column ip inet;
create index field_access_attempts_ip_idx on public.field_access_attempts (ip, at desc) where not succeeded and ip is not null;

-- Adresse du client telle que vue par le proxy de Supabase ; null si inconnue.
create function public.request_client_ip()
returns inet
language plpgsql
stable
set search_path = ''
as $$
declare
  raw text;
begin
  raw := nullif(btrim(coalesce(current_setting('request.headers', true), '{}')::json ->> 'cf-connecting-ip'), '');
  if raw is null then
    return null;
  end if;
  return raw::inet;
exception when others then
  return null;
end;
$$;
revoke execute on function public.request_client_ip() from public, anon, authenticated;

create or replace function public.claim_field_access(p_code text)
returns table (agent_id uuid, display_name text, role public.field_role, project_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  client inet := public.request_client_ip();
  a public.field_agents;
begin
  if caller is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if (select count(*) from public.field_access_attempts
      where user_id = caller and not succeeded and at > now() - interval '15 minutes') >= 8
     or (client is not null and (select count(*) from public.field_access_attempts
         where ip = client and not succeeded and at > now() - interval '15 minutes') >= 30) then
    raise exception 'Trop d''essais : réessayer dans un quart d''heure' using errcode = '54000';
  end if;

  select * into a from public.field_agents
  where code_hash = public.access_code_hash(p_code) and revoked_at is null;
  insert into public.field_access_attempts (user_id, succeeded, ip) values (caller, a.id is not null, client);
  if a.id is null then
    -- Pas d'exception : elle annulerait l'enregistrement de l'essai.
    return;
  end if;

  insert into public.field_agent_sessions (user_id, agent_id) values (caller, a.id)
  on conflict (user_id) do update set agent_id = excluded.agent_id, claimed_at = now();
  update public.field_agents set last_seen_at = now() where id = a.id;
  return query
    select a.id, a.display_name, a.role,
           case when o.kind = 'personal'
                then coalesce((select nullif(pr.full_name, '') from public.organization_members m
                               join public.profiles pr on pr.id = m.user_id
                               where m.org_id = o.id and m.role = 'owner' limit 1), o.name)
                else o.name end
    from public.organizations o where o.id = a.org_id;
end;
$$;
