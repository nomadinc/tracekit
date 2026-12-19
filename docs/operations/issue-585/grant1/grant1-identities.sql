-- PREPARATION ONLY. Exact owner Grant1 + expires_at + owner_grant_sha256 required.
-- No passwords, source/table privileges, permits or helper installation here.
\set ON_ERROR_STOP on
\if :{?expires_at}
\else
DO $$ BEGIN RAISE EXCEPTION 'BLOCKED: supply owner-approved expires_at'; END $$;
\endif
\if :{?owner_grant_sha256}
\else
DO $$ BEGIN RAISE EXCEPTION 'BLOCKED: supply exact approved owner grant SHA256'; END $$;
\endif
SELECT set_config('tracekit.issue585.grant1_expiry', :'expires_at', false);
SELECT set_config('tracekit.issue585.grant1_owner_sha256', :'owner_grant_sha256', false);
BEGIN;
SET LOCAL lock_timeout='2s';
DO $$ BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'Exact schema operator postgres/database required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.commerce_provider_connections c JOIN public.commerce_provider_accounts a ON a.connection_id=c.id AND a.organization_id=c.organization_id JOIN public.tracekit_business_contexts b ON b.organization_id=c.organization_id AND b.account_id=c.account_id WHERE c.id='4e644c93-7839-4a82-8470-1c6f25825f26' AND c.organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND c.account_id='4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d' AND c.provider='next29' AND a.id='e7c2b1e5-8465-4341-8f8c-89bc05cca367' AND b.id='stem-labs-8f6bb14b') THEN RAISE EXCEPTION 'Exact project/tenant authority missing'; END IF;
 IF current_setting('server_version_num')::int/10000<>17 THEN RAISE EXCEPTION 'Reviewed PostgreSQL17 required'; END IF;
 IF current_setting('tracekit.issue585.grant1_owner_sha256') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Owner evidence SHA required'; END IF;
 IF current_setting('tracekit.issue585.grant1_expiry')::timestamptz<=clock_timestamp() OR current_setting('tracekit.issue585.grant1_expiry')::timestamptz>clock_timestamp()+interval '2 hours' THEN RAISE EXCEPTION 'Expiry must be future and at most2hours'; END IF;
END $$;
CREATE ROLE tracekit_issue585_release NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD NULL CONNECTION LIMIT 3;
CREATE ROLE tracekit_issue585_lock_owner NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD NULL;
CREATE ROLE tracekit_issue585_permit_writer NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD NULL;
CREATE ROLE tracekit_issue585_permit_operator NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD NULL CONNECTION LIMIT 2;
ALTER ROLE tracekit_issue585_release VALID UNTIL :'expires_at';
ALTER ROLE tracekit_issue585_permit_operator VALID UNTIL :'expires_at';
ALTER ROLE tracekit_issue585_release SET search_path=pg_catalog,public;
ALTER ROLE tracekit_issue585_release SET row_security=on;
ALTER ROLE tracekit_issue585_release SET statement_timeout='10s';
ALTER ROLE tracekit_issue585_release SET lock_timeout='2s';
ALTER ROLE tracekit_issue585_release SET idle_in_transaction_session_timeout='15s';
ALTER ROLE tracekit_issue585_permit_operator SET search_path=pg_catalog;
ALTER ROLE tracekit_issue585_permit_operator SET row_security=on;
ALTER ROLE tracekit_issue585_permit_operator SET statement_timeout='5s';
ALTER ROLE tracekit_issue585_permit_operator SET lock_timeout='2s';
GRANT CONNECT,TEMPORARY ON DATABASE postgres TO tracekit_issue585_release;
GRANT CONNECT ON DATABASE postgres TO tracekit_issue585_permit_operator;
GRANT tracekit_issue585_permit_writer TO tracekit_issue585_permit_operator WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
COMMENT ON ROLE tracekit_issue585_release IS 'Issue585: inactive until explicitly approved private credential activation; no permit authority';
COMMENT ON ROLE tracekit_issue585_permit_operator IS 'Issue585: inactive automated custodian; activation requires bounded trust-model acceptance';
COMMIT;
