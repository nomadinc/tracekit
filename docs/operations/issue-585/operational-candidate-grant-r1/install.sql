begin;
do $$ begin
 if current_user<>'postgres' or session_user<>'postgres' or current_database()<>'postgres'
  or (select oid from pg_roles where rolname=current_user)<>16384
  or not (select ssl from pg_stat_ssl where pid=pg_backend_pid())
 then raise exception 'Exact existing TLS postgres installer required'; end if;
 if exists(select 1 from public.tracekit_publication_onboarding_runtime) then raise exception 'Expected inactive empty runtime latch'; end if;
 if to_regprocedure('public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)') is not null
  or exists(select 1 from supabase_migrations.schema_migrations where version='20261222001334')
 then raise exception 'Unexpected pre-existing helper/ledger; stop without adoption'; end if;
 if encode(sha256(convert_to(rtrim(pg_get_functiondef('public.claim_next29_resource_schedule(uuid,timestamptz,text,integer)'::regprocedure),E'\n'),'UTF8')),'hex')<>'3fdf77460a1e8ebb84d67c6db2e0e718510cfa875a382f3fef9e8080a18b9237'
 then raise exception 'Existing schedule claim function drift'; end if;
end $$;

create function public.claim_next29_webhook_order_schedule(
  p_schedule_id uuid, p_organization_id uuid, p_connection_id uuid,
  p_provider_account_id uuid, p_lease_owner text
) returns setof public.commerce_sync_schedules
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  v_schedule public.commerce_sync_schedules%rowtype;
  v_now timestamptz;
begin
  if p_lease_owner is null or p_lease_owner !~ '^next29-webhook:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then raise exception 'invalid Next29 webhook lease identity' using errcode='22023'; end if;
  select * into v_schedule from public.commerce_sync_schedules
    where id=p_schedule_id and organization_id=p_organization_id
      and connection_id=p_connection_id and provider_account_id=p_provider_account_id
      and resource='next29_orders' for update;
  if not found then return; end if;
  v_now:=clock_timestamp();
  if not v_schedule.enabled or v_schedule.activation_state<>'enabled'
    or v_schedule.sync_frequency='manual' or v_schedule.next_overlap_at is null
    or not public.commerce_schedule_permitted(v_schedule.organization_id,v_schedule.connection_id)
    or (v_schedule.lease_owner is null)<>(v_schedule.lease_expires_at is null)
    or (v_schedule.lease_owner is not null and v_schedule.lease_expires_at>=v_now)
    then return; end if;
  return query update public.commerce_sync_schedules s
    set lease_owner=p_lease_owner,lease_expires_at=v_now+interval '300 seconds',
      lease_heartbeat_at=v_now,updated_at=v_now
    where s.id=p_schedule_id returning s.*;
end $$;
revoke all on function public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text) to service_role;
do $$ begin
  if exists (
    select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where p.oid='public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)'::regprocedure
      and (a.grantee not in (p.proowner,'service_role'::regrole::oid)
        or a.privilege_type<>'EXECUTE'
        or (a.grantee='service_role'::regrole::oid and a.is_grantable))
  ) then raise exception 'Unexpected webhook claim function ACL; installation aborted'; end if;
end $$;
comment on function public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text) is
  'Fixed Orders-only shared schedule lease for signed webhook processing. No due-time, cursor, watermark, enabled-state or schedule-version changes.';

insert into supabase_migrations.schema_migrations(version,name,statements) values ('20261222001334','next29_webhook_order_schedule_lease',ARRAY[$issue585_migration$-- Additive, inactive until the corrected signed production webhook is deployed.
-- Existing scheduler claim function, source ACLs, RLS and import cursors are unchanged.
begin;
create function public.claim_next29_webhook_order_schedule(
  p_schedule_id uuid, p_organization_id uuid, p_connection_id uuid,
  p_provider_account_id uuid, p_lease_owner text
) returns setof public.commerce_sync_schedules
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  v_schedule public.commerce_sync_schedules%rowtype;
  v_now timestamptz;
begin
  if p_lease_owner is null or p_lease_owner !~ '^next29-webhook:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then raise exception 'invalid Next29 webhook lease identity' using errcode='22023'; end if;
  select * into v_schedule from public.commerce_sync_schedules
    where id=p_schedule_id and organization_id=p_organization_id
      and connection_id=p_connection_id and provider_account_id=p_provider_account_id
      and resource='next29_orders' for update;
  if not found then return; end if;
  v_now:=clock_timestamp();
  if not v_schedule.enabled or v_schedule.activation_state<>'enabled'
    or v_schedule.sync_frequency='manual' or v_schedule.next_overlap_at is null
    or not public.commerce_schedule_permitted(v_schedule.organization_id,v_schedule.connection_id)
    or (v_schedule.lease_owner is null)<>(v_schedule.lease_expires_at is null)
    or (v_schedule.lease_owner is not null and v_schedule.lease_expires_at>=v_now)
    then return; end if;
  return query update public.commerce_sync_schedules s
    set lease_owner=p_lease_owner,lease_expires_at=v_now+interval '300 seconds',
      lease_heartbeat_at=v_now,updated_at=v_now
    where s.id=p_schedule_id returning s.*;
end $$;
revoke all on function public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text) to service_role;
do $$ begin
  if exists (
    select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where p.oid='public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)'::regprocedure
      and (a.grantee not in (p.proowner,'service_role'::regrole::oid)
        or a.privilege_type<>'EXECUTE'
        or (a.grantee='service_role'::regrole::oid and a.is_grantable))
  ) then raise exception 'Unexpected webhook claim function ACL; installation aborted'; end if;
end $$;
comment on function public.claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text) is
  'Fixed Orders-only shared schedule lease for signed webhook processing. No due-time, cursor, watermark, enabled-state or schedule-version changes.';
commit;
$issue585_migration$]::text[]);
commit;
