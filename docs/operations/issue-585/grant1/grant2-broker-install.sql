-- GRANT2 ONLY, managed Supabase privileged installation operator required.
-- PostgreSQL17 CREATEROLE auto-admin grants cannot be stripped by postgres.
BEGIN;
DO $$ BEGIN IF current_database()<>'postgres' OR current_user<>pg_get_userbyid(10) OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) THEN RAISE EXCEPTION 'Managed privileged broker installation required; do not broaden postgres/publication role'; END IF; END $$;
\ir grant1-owner-isolation.sql
\ir ../../../../scripts/issue585/production/lock-broker.sql
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_lock_owner')) THEN RAISE EXCEPTION 'Broker owner membership remains'; END IF; END $$;
COMMIT;
