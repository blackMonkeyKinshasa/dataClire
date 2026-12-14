-- Supprime le schéma mono-utilisateur d'origine (anciens supabase/schema.sql et
-- connexions.sql) s'il a été collé dans le SQL Editor d'un projet.
--
-- Garde-fou : la migration ÉCHOUE, sans rien supprimer, si l'une de ces tables contient
-- au moins une ligne. La base de production doit être vierge (ADR 0007, décision CTO
-- du 2026-12-03). Sur une base neuve, cette migration ne fait rien.

do $$
declare
  legacy text;
  row_count bigint;
begin
  foreach legacy in array array[
    'users', 'subscriptions', 'invoices', 'projects', 'datasets', 'codebooks',
    'cleaning_rules', 'audit_logs', 'export_history',
    'connexions', 'projets_connectes', 'soumissions', 'journaux_sync', 'connexion_essais'
  ]
  loop
    if to_regclass('public.' || legacy) is not null then
      execute format('select count(*) from public.%I', legacy) into row_count;
      if row_count > 0 then
        raise exception 'Table historique public.% non vide (% ligne(s)) : migration annulée, rien n''a été supprimé.',
          legacy, row_count;
      end if;
    end if;
  end loop;
end
$$;

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();

drop table if exists
  public.connexion_essais,
  public.journaux_sync,
  public.soumissions,
  public.projets_connectes,
  public.connexions,
  public.export_history,
  public.audit_logs,
  public.cleaning_rules,
  public.codebooks,
  public.datasets,
  public.projects,
  public.invoices,
  public.subscriptions,
  public.users
  cascade;

drop type if exists
  public.statut_sync,
  public.statut_connexion,
  public.plateforme_collecte,
  public.data_source,
  public.variable_type,
  public.subscription_status,
  public.billing_interval,
  public.plan_id
  cascade;
