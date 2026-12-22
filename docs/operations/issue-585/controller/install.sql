-- OPTION B OFFLINE REPLACEMENT, NOT AUTHORIZED FOR INSTALLATION.
-- Fresh unseeded installation only, after accepted broker. Never install unsafe
-- grant2-mutation-guard.sql. Exclusive trusted controller credential custody required.
-- Per-DML permits remain; completion is checked before DURABLE issuer decision,
-- not a claim of physical-COMMIT-time revocation.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $$ BEGIN
 IF current_database()<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper)
 OR current_user<>pg_get_userbyid(10) THEN RAISE EXCEPTION 'Managed bootstrap required'; END IF;
END $$;
CREATE TABLE tracekit_issue585_lock.mutation_plans (
 backend_pid integer NOT NULL, backend_start timestamptz NOT NULL, transaction_id xid8 NOT NULL,
 action text NOT NULL CHECK(action IN('publish','rollback','reconcile')),
 authority_sha256 text NOT NULL CHECK(authority_sha256 ~ '^[0-9a-f]{64}$'),
 authorization_sha256 text NOT NULL CHECK(authorization_sha256 ~ '^[0-9a-f]{64}$'),
 -- Independently verified signed owner plan and private receipt provenance.
 plan_sha256 text NOT NULL CHECK(plan_sha256 ~ '^[0-9a-f]{64}$'),
 receipt_sha256 text CHECK(receipt_sha256 ~ '^[0-9a-f]{64}$'),
 transitions jsonb NOT NULL CHECK(jsonb_typeof(transitions)='array'),
 CHECK(plan_sha256=encode(sha256(convert_to(transitions::text,'UTF8')),'hex')),
 PRIMARY KEY(backend_pid,backend_start,transaction_id),
 FOREIGN KEY(backend_pid,backend_start,transaction_id)
 REFERENCES tracekit_issue585_lock.permits(backend_pid,backend_start,transaction_id),
 CHECK((action='publish' AND receipt_sha256 IS NULL AND jsonb_array_length(transitions)=476)
    OR (action='rollback' AND receipt_sha256 IS NOT NULL AND jsonb_array_length(transitions)=475)
    OR (action='reconcile' AND receipt_sha256 IS NOT NULL AND transitions='[]'::jsonb))
);
CREATE TABLE tracekit_issue585_lock.mutation_uses (
 backend_pid integer NOT NULL, backend_start timestamptz NOT NULL, transaction_id xid8 NOT NULL,
 transition_index integer NOT NULL,
 PRIMARY KEY(backend_pid,backend_start,transaction_id,transition_index),
 FOREIGN KEY(backend_pid,backend_start,transaction_id)
 REFERENCES tracekit_issue585_lock.mutation_plans(backend_pid,backend_start,transaction_id)
);
REVOKE ALL ON tracekit_issue585_lock.mutation_plans,tracekit_issue585_lock.mutation_uses FROM PUBLIC;
GRANT SELECT,INSERT ON tracekit_issue585_lock.mutation_plans TO tracekit_issue585_permit_writer;
-- No UPDATE/DELETE, issuer cannot rewrite a plan; release cannot read/write plans.
CREATE FUNCTION tracekit_issue585_lock.effective_mutation_permit()
RETURNS tracekit_issue585_lock.permits LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog SET row_security=on AS $guard$
DECLARE p tracekit_issue585_lock.permits%ROWTYPE; b record;
BEGIN
 IF session_user<>'tracekit_issue585_release' OR current_setting('session_replication_role')<>'origin'
 OR current_setting('transaction_isolation')<>'read committed' OR current_setting('transaction_read_only')<>'off'
 OR pg_has_role(session_user,'tracekit_issue585_permit_writer','MEMBER')
 OR pg_has_role(session_user,'tracekit_issue585_lock_owner','MEMBER')
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_identity_denied'; END IF;
 SELECT * INTO b FROM pg_stat_activity WHERE pid=pg_backend_pid();
 SELECT * INTO p FROM tracekit_issue585_lock.permits WHERE backend_pid=pg_backend_pid()
 AND backend_start=b.backend_start AND transaction_id=pg_current_xact_id();
 IF NOT FOUND OR NOT p.active OR p.caller<>session_user OR p.action NOT IN('publish','rollback','reconcile')
 OR p.backend_start>transaction_timestamp() OR transaction_timestamp()<p.valid_from
 OR clock_timestamp()>=p.valid_until OR p.attested_at>clock_timestamp()
 OR NOT(p.stop_clear AND p.writers_held AND p.host_first)
 OR p.authorization_sha256 IS DISTINCT FROM current_setting('tracekit.issue585.authorization_sha256',true)
 OR p.authority_sha256 IS DISTINCT FROM current_setting('tracekit.issue585.authority_sha256',true)
 OR p.manifest_sha256 IS DISTINCT FROM current_setting('tracekit.issue585.manifest_sha256',true)
 OR p.action IS DISTINCT FROM current_setting('tracekit.issue585.action',true)
 OR p.nonce IS DISTINCT FROM current_setting('tracekit.issue585.nonce',true)
 OR b.application_name<>'i585-'||substr(encode(sha256(convert_to('tracekit.issue585.backend.v1:'||p.nonce||':'||p.authorization_sha256,'UTF8')),'hex'),1,56)
 OR p.cohort_sha256<>'a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc'
 OR p.scope<>'{"organization_id":"8f6bb14b-2126-49b8-bfdb-c60edbc3549b","account_id":"4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d","connection_id":"4e644c93-7839-4a82-8470-1c6f25825f26","provider_account_id":"e7c2b1e5-8465-4341-8f8c-89bc05cca367","business_context_id":"stem-labs-8f6bb14b","provider":"next29","purpose":"sales"}'::jsonb
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_permit_denied'; END IF;
 -- A protected permit is not enough: accepted candidate locking must already hold.
 IF p.relation_oids IS DISTINCT FROM ARRAY['public.platform_orders'::regclass::oid,'public.people'::regclass::oid,
 'public.person_source_identities'::regclass::oid,'public.commerce_source_mappings'::regclass::oid,
 'public.commerce_evidence_records'::regclass::oid,'public.commerce_sync_runs'::regclass::oid,
 'public.commerce_sync_schedules'::regclass::oid,'public.tracekit_context_publication_routes'::regclass::oid,
 'public.tracekit_historical_publication_approvals'::regclass::oid,'public.tracekit_published_orders'::regclass::oid]
 OR EXISTS(SELECT 1 FROM unnest(p.relation_oids) r WHERE NOT EXISTS(SELECT 1 FROM pg_locks l
 WHERE l.pid=pg_backend_pid() AND l.relation=r AND l.mode='ShareUpdateExclusiveLock' AND l.granted))
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_locks_denied'; END IF;
 RETURN p;
END $guard$;
CREATE FUNCTION tracekit_issue585_lock.guard_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $guard$
DECLARE p tracekit_issue585_lock.permits%ROWTYPE; plan tracekit_issue585_lock.mutation_plans%ROWTYPE;
 before_row jsonb; after_row jsonb; normalized_before jsonb; normalized_after jsonb; transition jsonb; idx integer; matches integer;
BEGIN
 -- Only the temporary release identity is constrained. Existing service writer
 -- is unchanged; source mutation by other identities remains their existing RLS.
 IF session_user<>'tracekit_issue585_release' THEN RETURN NULL; END IF;
 p:=tracekit_issue585_lock.effective_mutation_permit();
 SELECT * INTO plan FROM tracekit_issue585_lock.mutation_plans WHERE backend_pid=p.backend_pid
 AND backend_start=p.backend_start AND transaction_id=p.transaction_id;
 IF NOT FOUND OR plan.action<>p.action OR plan.authority_sha256<>p.authority_sha256
 OR plan.authorization_sha256<>p.authorization_sha256 OR p.action='reconcile'
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_plan_denied'; END IF;
 before_row:=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END;
 after_row:=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END;
 normalized_before:=before_row; normalized_after:=after_row;
 IF TG_TABLE_NAME='platform_orders' THEN
   IF TG_OP<>'UPDATE' OR (p.action='publish' AND (OLD.business_context_id IS NOT NULL OR NEW.business_context_id IS DISTINCT FROM 'stem-labs-8f6bb14b'))
   OR (p.action='rollback' AND (OLD.business_context_id IS DISTINCT FROM 'stem-labs-8f6bb14b' OR NEW.business_context_id IS NOT NULL))
   OR (before_row-'business_context_id') IS DISTINCT FROM (after_row-'business_context_id')
   THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_context_denied'; END IF;
 ELSIF TG_TABLE_NAME='tracekit_context_publication_routes' THEN
   IF p.action='publish' THEN
     IF TG_OP='DELETE' OR NEW.authority_sha256<>p.authority_sha256
     OR (TG_OP='INSERT' AND (NEW.enabled OR NEW.activated_at IS NOT NULL))
     OR (TG_OP='UPDATE' AND (OLD.enabled OR OLD.activated_at IS NOT NULL OR NOT NEW.enabled
       OR NEW.activated_at IS DISTINCT FROM statement_timestamp()
       OR (before_row-ARRAY['enabled','activated_at']) IS DISTINCT FROM (after_row-ARRAY['enabled','activated_at'])))
     THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_route_denied'; END IF;
     -- Only nondeterministic latch output is normalized; exact cutoff/authority,
     -- scope and enabled transitions remain checksum-bound in protected plan.
     normalized_after:=after_row-'activated_at';
     normalized_before:=before_row-'activated_at';
   ELSIF TG_OP<>'UPDATE' OR NOT OLD.enabled OR NEW.enabled
     OR (before_row-'enabled') IS DISTINCT FROM (after_row-'enabled') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_route_rollback_denied'; END IF;
 ELSIF TG_TABLE_NAME IN('tracekit_historical_publication_approvals','tracekit_published_orders') THEN
   IF (p.action='publish' AND (TG_OP<>'INSERT' OR NEW.authority_sha256<>p.authority_sha256))
   OR (p.action='rollback' AND TG_OP<>'DELETE') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_operation_denied'; END IF;
 ELSE RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_relation_denied'; END IF;
 transition:=jsonb_build_object('table',TG_TABLE_NAME,'operation',TG_OP,
 'before_sha256',CASE WHEN normalized_before IS NOT NULL THEN encode(sha256(convert_to(normalized_before::text,'UTF8')),'hex') END,
 'after_sha256',CASE WHEN normalized_after IS NOT NULL THEN encode(sha256(convert_to(normalized_after::text,'UTF8')),'hex') END);
 SELECT count(*),min(n::integer) INTO matches,idx FROM jsonb_array_elements(plan.transitions) WITH ORDINALITY t(v,n) WHERE v=transition;
 IF matches<>1 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_exact_transition_denied'; END IF;
 INSERT INTO tracekit_issue585_lock.mutation_uses VALUES(p.backend_pid,p.backend_start,p.transaction_id,idx);
 RETURN NULL;
END $guard$;
CREATE FUNCTION tracekit_issue585_lock.controller_complete() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=on AS $guard$
DECLARE p tracekit_issue585_lock.permits%ROWTYPE; expected integer; actual integer;
BEGIN
 p:=tracekit_issue585_lock.effective_mutation_permit();
 SELECT jsonb_array_length(transitions) INTO expected FROM tracekit_issue585_lock.mutation_plans
 WHERE backend_pid=p.backend_pid AND backend_start=p.backend_start AND transaction_id=p.transaction_id
 AND action=p.action AND authority_sha256=p.authority_sha256 AND authorization_sha256=p.authorization_sha256;
 SELECT count(*) INTO actual FROM tracekit_issue585_lock.mutation_uses WHERE backend_pid=p.backend_pid
 AND backend_start=p.backend_start AND transaction_id=p.transaction_id;
 IF expected IS NULL OR actual<>expected THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='mutation_plan_incomplete'; END IF;
 RETURN;
END $guard$;
REVOKE ALL ON FUNCTION tracekit_issue585_lock.effective_mutation_permit(),tracekit_issue585_lock.guard_mutation(),tracekit_issue585_lock.controller_complete() FROM PUBLIC;
-- Functions owned by managed bootstrap: they only access private permits/plans,
-- not privileged source reads or general SQL. No EXECUTE granted to release.
CREATE TRIGGER issue585_mutation_guard AFTER INSERT OR UPDATE OR DELETE ON public.platform_orders
FOR EACH ROW EXECUTE FUNCTION tracekit_issue585_lock.guard_mutation();
CREATE TRIGGER issue585_mutation_guard AFTER INSERT OR UPDATE OR DELETE ON public.tracekit_context_publication_routes
FOR EACH ROW EXECUTE FUNCTION tracekit_issue585_lock.guard_mutation();
CREATE TRIGGER issue585_mutation_guard AFTER INSERT OR UPDATE OR DELETE ON public.tracekit_historical_publication_approvals
FOR EACH ROW EXECUTE FUNCTION tracekit_issue585_lock.guard_mutation();
CREATE TRIGGER issue585_mutation_guard AFTER INSERT OR UPDATE OR DELETE ON public.tracekit_published_orders
FOR EACH ROW EXECUTE FUNCTION tracekit_issue585_lock.guard_mutation();
GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.controller_complete() TO tracekit_issue585_release;
COMMIT;
