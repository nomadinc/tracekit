-- Grant1B ONLY, after bounded automated-custodian/host-profile acceptance.
-- Receipt hashes are provenance; explicit owner authorization is still required.
\set ON_ERROR_STOP on
\if :{?expires_at}
\else
DO $$ BEGIN RAISE EXCEPTION 'Missing approved expiry'; END $$;
\endif
\if :{?custodian_acceptance_sha256}
\else
DO $$ BEGIN RAISE EXCEPTION 'Missing bounded custodian acceptance receipt'; END $$;
\endif
SELECT set_config('tracekit.issue585.custodian_acceptance_sha256', :'custodian_acceptance_sha256',false);
SELECT set_config('tracekit.issue585.activation_expiry', :'expires_at',false);
BEGIN;
DO $$ BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'Exact schema operator required'; END IF;
 IF current_setting('tracekit.issue585.custodian_acceptance_sha256') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid acceptance receipt hash'; END IF;
 IF current_setting('tracekit.issue585.activation_expiry')::timestamptz<=clock_timestamp() OR current_setting('tracekit.issue585.activation_expiry')::timestamptz>clock_timestamp()+interval '2hours' THEN RAISE EXCEPTION 'Expiry outside approved bound'; END IF;
 IF pg_has_role('tracekit_issue585_release','tracekit_issue585_lock_owner','MEMBER') OR pg_has_role('tracekit_issue585_release','tracekit_issue585_permit_writer','MEMBER') THEN RAISE EXCEPTION 'Publication authority not separated'; END IF;
END $$;
ALTER ROLE tracekit_issue585_release LOGIN VALID UNTIL :'expires_at';
ALTER ROLE tracekit_issue585_permit_operator LOGIN VALID UNTIL :'expires_at';
-- PASSWORD NULL remains until owner sets each dedicated password privately.
COMMIT;
