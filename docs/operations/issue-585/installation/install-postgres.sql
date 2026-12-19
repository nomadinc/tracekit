-- OFFLINE ONLY. Fresh unseeded install as existing trusted postgres.
-- No credentials/role creation/publication. Managed bootstrap edge is retained.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='2s';
DO $$ BEGIN IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolcreaterole AND rolbypassrls) OR current_setting('server_version_num')::int/10000<>17 THEN RAISE EXCEPTION 'Exact trusted ordinary postgres installer required'; END IF; IF NOT (NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE
 (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
  OR m.member IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')))
 AND NOT(
  (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
   AND m.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
  OR(m.roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND m.member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator')
   AND m.grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option)))
 AND (SELECT count(*)=4 FROM pg_auth_members WHERE roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')) AND member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND grantor=10 AND admin_option AND NOT inherit_option AND NOT set_option)
 AND (SELECT count(*)=1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator') AND grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT admin_option AND NOT inherit_option AND set_option)
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 AND NOT pg_has_role('tracekit_issue585_release','postgres','MEMBER')
 AND NOT pg_has_role('tracekit_issue585_permit_operator','postgres','MEMBER')
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_permit_writer') AND rolcanlogin)) THEN RAISE EXCEPTION 'Unexpected role boundary'; END IF; END $$;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.tracekit_context_publication_routes) OR EXISTS(SELECT 1 FROM public.tracekit_published_orders) OR EXISTS(SELECT 1 FROM public.tracekit_historical_publication_approvals) THEN RAISE EXCEPTION 'Unseeded migration required'; END IF; END $$;
GRANT tracekit_issue585_lock_owner TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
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
GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() TO tracekit_issue585_release;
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


GRANT USAGE ON SCHEMA tracekit_issue585_lock TO tracekit_issue585_permit_writer;
GRANT SELECT,INSERT ON tracekit_issue585_lock.permits TO tracekit_issue585_permit_writer;
GRANT UPDATE(active) ON tracekit_issue585_lock.permits TO tracekit_issue585_permit_writer;

REVOKE tracekit_issue585_lock_owner FROM postgres GRANTED BY postgres;
DO $$ BEGIN IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolcreaterole AND rolbypassrls) OR current_setting('server_version_num')::int/10000<>17 THEN RAISE EXCEPTION 'Exact trusted ordinary postgres installer required'; END IF; IF NOT (NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE
 (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
  OR m.member IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')))
 AND NOT(
  (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
   AND m.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
  OR(m.roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND m.member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator')
   AND m.grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option)))
 AND (SELECT count(*)=4 FROM pg_auth_members WHERE roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')) AND member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND grantor=10 AND admin_option AND NOT inherit_option AND NOT set_option)
 AND (SELECT count(*)=1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator') AND grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT admin_option AND NOT inherit_option AND set_option)
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 AND NOT pg_has_role('tracekit_issue585_release','postgres','MEMBER')
 AND NOT pg_has_role('tracekit_issue585_permit_operator','postgres','MEMBER')
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_permit_writer') AND rolcanlogin)) THEN RAISE EXCEPTION 'Unexpected role boundary'; END IF; END $$;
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


DO $$ BEGIN IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolcreaterole AND rolbypassrls) OR current_setting('server_version_num')::int/10000<>17 THEN RAISE EXCEPTION 'Exact trusted ordinary postgres installer required'; END IF; IF NOT (NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE
 (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
  OR m.member IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')))
 AND NOT(
  (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
   AND m.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
  OR(m.roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND m.member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator')
   AND m.grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option)))
 AND (SELECT count(*)=4 FROM pg_auth_members WHERE roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')) AND member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND grantor=10 AND admin_option AND NOT inherit_option AND NOT set_option)
 AND (SELECT count(*)=1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator') AND grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT admin_option AND NOT inherit_option AND set_option)
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 AND NOT pg_has_role('tracekit_issue585_release','postgres','MEMBER')
 AND NOT pg_has_role('tracekit_issue585_permit_operator','postgres','MEMBER')
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_permit_writer') AND rolcanlogin)) THEN RAISE EXCEPTION 'Unexpected role boundary'; END IF; END $$;
DO $$ BEGIN IF pg_has_role('postgres','tracekit_issue585_lock_owner','SET') OR pg_has_role('postgres','tracekit_issue585_lock_owner','USAGE') THEN RAISE EXCEPTION 'Temporary assumption authority remains'; END IF; END $$;
COMMIT;
