CREATE OR REPLACE FUNCTION public.claim_next29_resource_schedule(p_schedule_id uuid, p_now timestamp with time zone, p_lease_owner text, p_lease_seconds integer DEFAULT 300)
 RETURNS SETOF commerce_sync_schedules
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_schedule public.commerce_sync_schedules%rowtype;
begin
  if nullif(btrim(p_lease_owner),'') is null
    or p_lease_seconds<30
    or p_lease_seconds>1800 then
    raise exception 'invalid 29Next schedule lease request' using errcode='22023';
  end if;

  select * into v_schedule
  from public.commerce_sync_schedules
  where id=p_schedule_id
  for update;

  if not found then return; end if;
  if v_schedule.resource not in ('next29_orders','next29_subscriptions','next29_disputes')
    or not v_schedule.enabled
    or v_schedule.activation_state<>'enabled'
    or v_schedule.sync_frequency='manual'
    or v_schedule.next_overlap_at is null
    or v_schedule.next_overlap_at>p_now
    or not public.commerce_schedule_permitted(v_schedule.organization_id,v_schedule.connection_id)
    or (v_schedule.lease_owner is not null and v_schedule.lease_expires_at>=p_now) then
    return;
  end if;

  return query
  update public.commerce_sync_schedules s
  set lease_owner=p_lease_owner,
      lease_expires_at=p_now+make_interval(secs=>p_lease_seconds),
      lease_heartbeat_at=p_now,
      last_enqueued_at=p_now,
      updated_at=p_now
  where s.id=p_schedule_id
  returning s.*;
end $function$

