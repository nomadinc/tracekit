-- Separately approved revocation. No business rows/STOP/schedules changed.
BEGIN;
ALTER ROLE tracekit_issue585_release NOLOGIN PASSWORD NULL;
ALTER ROLE tracekit_issue585_permit_operator NOLOGIN PASSWORD NULL;
REVOKE tracekit_issue585_permit_writer FROM tracekit_issue585_permit_operator;
REVOKE CONNECT,TEMPORARY ON DATABASE postgres FROM tracekit_issue585_release;
REVOKE CONNECT ON DATABASE postgres FROM tracekit_issue585_permit_operator;
COMMIT;
-- Existing sessions survive VALID UNTIL/NOLOGIN. Capture metadata only.
-- Exact PID/start/role/name close requires a separately approved private receipt.
SELECT jsonb_agg(jsonb_build_object('pid',pid,'backend_start',backend_start,'role',usename,'application_name',application_name)) FROM pg_stat_activity WHERE usename IN('tracekit_issue585_release','tracekit_issue585_permit_operator') AND pid<>pg_backend_pid();

