-- Gate entry into runnable work, including direct inserts, requeues and lease claims.
create function public.require_enabled_commerce_run_connection()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  connection_status text;
begin
  if new.status not in ('queued', 'running') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if (new.status, new.organization_id, new.connection_id, new.provider_account_id, new.attempt)
       is not distinct from
       (old.status, old.organization_id, old.connection_id, old.provider_account_id, old.attempt) then
      return new;
    end if;
  end if;

  select c.status into connection_status
    from public.commerce_provider_connections c
    where c.id = new.connection_id and c.organization_id = new.organization_id
    for share;
  if not found or connection_status in ('disabled', 'revoked') then
    raise exception 'Provider connection execution is disabled.' using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke all on function public.require_enabled_commerce_run_connection() from public, anon, authenticated;

create trigger require_enabled_commerce_run_connection
before insert or update of status, organization_id, connection_id, provider_account_id, attempt
on public.commerce_sync_runs
for each row execute function public.require_enabled_commerce_run_connection();
