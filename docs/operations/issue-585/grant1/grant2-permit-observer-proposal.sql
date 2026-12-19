-- NOT ACCEPTED/NOT AUTHORIZED. Bounded automated-custodian review required.
-- GRANT2 dependency: accepted private broker schema. Existing postgres owner is
-- requires the managed schema installation authority; no global monitoring grant to permit login.
BEGIN;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE n.nspname='tracekit_issue585_lock' AND r.rolname=current_user AND r.rolsuper) THEN RAISE EXCEPTION 'Managed schema owner required'; END IF; END $$;
CREATE FUNCTION tracekit_issue585_lock.observe_release(p_pid integer,p_nonce text,p_authorization text,p_xid xid8)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $$
 SELECT jsonb_build_object('pid',a.pid,'backend_start',a.backend_start,'role',a.usename,'application_name',a.application_name,'backend_xid',a.backend_xid::text,'transaction_start',a.xact_start,'observed_at',clock_timestamp(),
 'route_count',(SELECT count(*) FROM public.tracekit_context_publication_routes),'publication_count',(SELECT count(*) FROM public.tracekit_published_orders),'approval_count',(SELECT count(*) FROM public.tracekit_historical_publication_approvals),
 'schedule_count',(SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26'),
 'enabled_schedules',(SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND enabled),
 'leased_schedules',(SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND (lease_owner IS NOT NULL OR lease_expires_at IS NOT NULL)),
 'active_runs',(SELECT count(*) FROM public.commerce_sync_runs WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND status IN('queued','running')))
 FROM pg_stat_activity a WHERE a.pid=p_pid AND a.usename='tracekit_issue585_release' AND a.backend_type='client backend'
 AND p_nonce ~ '^[0-9a-f]{64}$' AND p_authorization ~ '^[0-9a-f]{64}$'
 AND a.application_name='i585-'||substr(encode(sha256(convert_to('tracekit.issue585.backend.v1:'||p_nonce||':'||p_authorization,'UTF8')),'hex'),1,56)
 AND a.backend_xid::text=mod(p_xid::text::numeric,4294967296)::text
 AND pg_current_xact_id()::text::numeric-p_xid::text::numeric BETWEEN 0 AND 2147483647;
$$;
REVOKE ALL ON FUNCTION tracekit_issue585_lock.observe_release(integer,text,text,xid8) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.observe_release(integer,text,text,xid8) TO tracekit_issue585_permit_operator;
GRANT USAGE ON SCHEMA tracekit_issue585_lock TO tracekit_issue585_permit_operator;

COMMIT;
