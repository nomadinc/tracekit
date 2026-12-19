-- OFFLINE INSTALLATION CANDIDATE ONLY. Requires separate Grant 1, atomic install,
-- exact reviewed role identities and privileged installer. Never run by CLI.
-- Required precreated NOLOGIN role: tracekit_issue585_lock_owner.
-- Required precreated NOLOGIN permit authority: tracekit_issue585_permit_writer.
-- Proposed exact LOGIN: tracekit_issue585_release (not established).
CREATE SCHEMA tracekit_issue585_lock;
REVOKE ALL ON SCHEMA tracekit_issue585_lock FROM PUBLIC;
CREATE TABLE tracekit_issue585_lock.permits (
 backend_pid integer NOT NULL, backend_start timestamptz NOT NULL,
 transaction_id xid8 NOT NULL, caller name NOT NULL,
 nonce text NOT NULL CHECK(nonce ~ '^[0-9a-f]{64}$'),
 authorization_sha256 text NOT NULL CHECK(authorization_sha256 ~ '^[0-9a-f]{64}$'),
 authority_sha256 text NOT NULL CHECK(authority_sha256 ~ '^[0-9a-f]{64}$'),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[0-9a-f]{64}$'),
 cohort_sha256 text NOT NULL, scope jsonb NOT NULL,
 action text NOT NULL CHECK(action IN('publish','rollback','reconcile')),
 valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
 attested_at timestamptz NOT NULL, stop_clear boolean NOT NULL,
 writers_held boolean NOT NULL, host_first boolean NOT NULL,
 relation_oids oid[] NOT NULL, active boolean NOT NULL DEFAULT false,
 PRIMARY KEY(backend_pid,backend_start,transaction_id),
 UNIQUE(backend_pid,transaction_id),
 CHECK(valid_until>valid_from AND valid_until-valid_from<=interval '90 seconds')
);
REVOKE ALL ON tracekit_issue585_lock.permits FROM PUBLIC;
CREATE FUNCTION tracekit_issue585_lock.acquire() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on SET lock_timeout = '2s'
AS $broker$
DECLARE p tracekit_issue585_lock.permits%ROWTYPE; actual oid[];
BEGIN
 IF session_user <> 'tracekit_issue585_release' OR current_user <> 'tracekit_issue585_lock_owner'
    OR current_setting('session_replication_role') <> 'origin'
    OR current_setting('transaction_isolation') <> 'read committed'
    OR current_setting('transaction_read_only') <> 'off'
    OR pg_has_role(session_user,current_user,'MEMBER')
    OR pg_has_role(session_user,'tracekit_issue585_permit_writer','MEMBER')
    OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND
       (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
    OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user))
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='lock_broker_identity_denied'; END IF;
 -- xid8 is cluster-unique across backend/PID reuse. Backend start is
 -- independently verified by the permit custodian, never privileged here.
 SELECT * INTO p FROM tracekit_issue585_lock.permits
 WHERE backend_pid=pg_backend_pid() AND transaction_id=pg_current_xact_id();
 IF NOT FOUND OR NOT p.active OR p.caller<>session_user OR p.backend_start>transaction_timestamp()
    OR p.authorization_sha256 IS DISTINCT FROM current_setting('tracekit.issue585.authorization_sha256',true)
    OR p.authority_sha256 IS DISTINCT FROM current_setting('tracekit.issue585.authority_sha256',true)
    OR p.manifest_sha256 IS DISTINCT FROM current_setting('tracekit.issue585.manifest_sha256',true)
    OR p.action IS DISTINCT FROM current_setting('tracekit.issue585.action',true)
    OR p.nonce IS DISTINCT FROM current_setting('tracekit.issue585.nonce',true)
    OR current_setting('application_name') <> 'i585-'||substr(encode(sha256(convert_to('tracekit.issue585.backend.v1:'||p.nonce||':'||p.authorization_sha256,'UTF8')),'hex'),1,56)
    OR p.cohort_sha256 <> 'a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc'
    OR p.scope <> '{"organization_id":"8f6bb14b-2126-49b8-bfdb-c60edbc3549b","account_id":"4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d","connection_id":"4e644c93-7839-4a82-8470-1c6f25825f26","provider_account_id":"e7c2b1e5-8465-4341-8f8c-89bc05cca367","business_context_id":"stem-labs-8f6bb14b","provider":"next29","purpose":"sales"}'::jsonb
    OR NOT(p.stop_clear AND p.writers_held AND p.host_first)
    OR transaction_timestamp()<p.valid_from OR clock_timestamp()>=p.valid_until
    OR p.attested_at>clock_timestamp() OR clock_timestamp()-p.attested_at>interval '5 seconds'
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='lock_broker_permit_denied'; END IF;
 actual:=ARRAY['public.platform_orders'::regclass::oid,'public.people'::regclass::oid,
 'public.person_source_identities'::regclass::oid,'public.commerce_source_mappings'::regclass::oid,
 'public.commerce_evidence_records'::regclass::oid,'public.commerce_sync_runs'::regclass::oid,
 'public.commerce_sync_schedules'::regclass::oid,'public.tracekit_context_publication_routes'::regclass::oid,
 'public.tracekit_historical_publication_approvals'::regclass::oid,'public.tracekit_published_orders'::regclass::oid];
 IF p.relation_oids IS DISTINCT FROM actual OR EXISTS(SELECT 1 FROM pg_class WHERE oid=ANY(actual) AND (relkind<>'r' OR relispartition)) OR EXISTS(SELECT 1 FROM pg_inherits WHERE inhparent=ANY(actual) OR inhrelid=ANY(actual)) THEN
 RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='lock_broker_relations_denied'; END IF;
 -- No arguments, no dynamic SQL, no reads/writes of source or publication rows.
 LOCK TABLE ONLY public.platform_orders,ONLY public.people,ONLY public.person_source_identities,
 ONLY public.commerce_source_mappings,ONLY public.commerce_evidence_records,ONLY public.commerce_sync_runs,
 ONLY public.commerce_sync_schedules,ONLY public.tracekit_context_publication_routes,
 ONLY public.tracekit_historical_publication_approvals,ONLY public.tracekit_published_orders
 IN SHARE UPDATE EXCLUSIVE MODE;
 IF p.relation_oids IS DISTINCT FROM ARRAY['public.platform_orders'::regclass::oid,'public.people'::regclass::oid,
 'public.person_source_identities'::regclass::oid,'public.commerce_source_mappings'::regclass::oid,
 'public.commerce_evidence_records'::regclass::oid,'public.commerce_sync_runs'::regclass::oid,
 'public.commerce_sync_schedules'::regclass::oid,'public.tracekit_context_publication_routes'::regclass::oid,
 'public.tracekit_historical_publication_approvals'::regclass::oid,'public.tracekit_published_orders'::regclass::oid]
 OR EXISTS(SELECT 1 FROM pg_inherits WHERE inhparent=ANY(actual) OR inhrelid=ANY(actual))
 OR NOT EXISTS(SELECT 1 FROM tracekit_issue585_lock.permits q WHERE q.backend_pid=pg_backend_pid() AND q.transaction_id=pg_current_xact_id() AND to_jsonb(q)=to_jsonb(p) AND q.active)
 OR clock_timestamp()-p.attested_at>interval '5 seconds' OR clock_timestamp()>=p.valid_until THEN
 RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='lock_broker_catalog_or_deadline_changed'; END IF;
END
$broker$;
REVOKE ALL ON FUNCTION tracekit_issue585_lock.acquire() FROM PUBLIC;
-- Temporary CREATE is needed solely for ownership transfer during atomic install.
GRANT USAGE,CREATE ON SCHEMA tracekit_issue585_lock TO tracekit_issue585_lock_owner;
ALTER FUNCTION tracekit_issue585_lock.acquire() OWNER TO tracekit_issue585_lock_owner;
REVOKE CREATE ON SCHEMA tracekit_issue585_lock FROM tracekit_issue585_lock_owner;
GRANT USAGE ON SCHEMA public TO tracekit_issue585_lock_owner;
GRANT SELECT ON tracekit_issue585_lock.permits TO tracekit_issue585_lock_owner;
GRANT MAINTAIN ON public.platform_orders,public.people,public.person_source_identities,
 public.commerce_source_mappings,public.commerce_evidence_records,public.commerce_sync_runs,
 public.commerce_sync_schedules,public.tracekit_context_publication_routes,
 public.tracekit_historical_publication_approvals,public.tracekit_published_orders
 TO tracekit_issue585_lock_owner;
GRANT USAGE ON SCHEMA tracekit_issue585_lock TO tracekit_issue585_release;
GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() TO tracekit_issue585_release;

GRANT USAGE ON SCHEMA tracekit_issue585_lock TO tracekit_issue585_permit_writer;
GRANT SELECT,INSERT ON tracekit_issue585_lock.permits TO tracekit_issue585_permit_writer;
GRANT UPDATE(active) ON tracekit_issue585_lock.permits TO tracekit_issue585_permit_writer;
