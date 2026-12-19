-- Disposable PostgreSQL 17 only. Start as the local cluster bootstrap role.
\set ON_ERROR_STOP on
BEGIN;
DO $$BEGIN
 IF current_setting('server_version_num')::integer / 10000 <> 17
    OR current_database() <> 'issue585_disposable' THEN
  RAISE EXCEPTION 'Requires PostgreSQL 17 and the disposable fixture database';
 END IF;
END$$;
CREATE ROLE fixture_admin CREATEROLE NOLOGIN;
GRANT CREATE ON DATABASE issue585_disposable TO fixture_admin;
SET SESSION AUTHORIZATION fixture_admin;
SET LOCAL createrole_self_grant = '';
CREATE ROLE fixture_broker NOLOGIN;
CREATE ROLE fixture_release NOLOGIN;
CREATE ROLE fixture_issuer NOLOGIN;
DO $$BEGIN
 IF NOT EXISTS (
   SELECT FROM pg_auth_members
   WHERE roleid = 'fixture_broker'::regrole AND member = 'fixture_admin'::regrole
     AND grantor = 10 AND admin_option AND NOT set_option AND NOT inherit_option
 ) OR pg_has_role('fixture_broker','SET') OR pg_has_role('fixture_broker','USAGE') THEN
  RAISE EXCEPTION 'Unexpected bootstrap grant';
 END IF;
 BEGIN
  EXECUTE 'SET ROLE fixture_broker';
  RAISE EXCEPTION 'SET ROLE unexpectedly worked';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END$$;
GRANT fixture_broker TO fixture_admin WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY fixture_admin;
CREATE SCHEMA fixture_private;
REVOKE ALL ON SCHEMA fixture_private FROM PUBLIC;
CREATE TABLE fixture_private.permits (id integer PRIMARY KEY);
INSERT INTO fixture_private.permits VALUES (1);
GRANT USAGE ON SCHEMA fixture_private TO fixture_broker, fixture_release, fixture_issuer;
GRANT SELECT ON fixture_private.permits TO fixture_broker;
GRANT INSERT ON fixture_private.permits TO fixture_issuer;
CREATE FUNCTION fixture_private.acquire() RETURNS name
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$BEGIN
 IF session_user <> 'fixture_release' OR current_user <> 'fixture_broker'
    OR NOT EXISTS (SELECT FROM fixture_private.permits WHERE id = 1) THEN
  RAISE insufficient_privilege;
 END IF;
 RETURN current_user;
END$$;
REVOKE ALL ON FUNCTION fixture_private.acquire() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fixture_private.acquire() TO fixture_release;
GRANT CREATE ON SCHEMA fixture_private TO fixture_broker;
ALTER FUNCTION fixture_private.acquire() OWNER TO fixture_broker;
REVOKE CREATE ON SCHEMA fixture_private FROM fixture_broker;
REVOKE fixture_broker FROM fixture_admin GRANTED BY fixture_admin;
DO $$BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid = 'fixture_broker'::regrole) <> 1
 OR pg_has_role('fixture_broker','SET') OR pg_has_role('fixture_broker','USAGE')
 OR EXISTS(SELECT FROM pg_auth_members WHERE member = 'fixture_broker'::regrole)
 OR has_schema_privilege('fixture_broker','fixture_private','CREATE') THEN
  RAISE EXCEPTION 'Final broker boundary violated';
 END IF;
END$$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION fixture_release;
DO $$BEGIN
 IF fixture_private.acquire() <> 'fixture_broker'
 OR pg_has_role('fixture_broker','MEMBER') OR pg_has_role('fixture_admin','MEMBER')
 OR pg_has_role('fixture_issuer','MEMBER')
 OR has_table_privilege('fixture_private.permits','INSERT')
 OR has_table_privilege('fixture_private.permits','SELECT') THEN
  RAISE EXCEPTION 'Release boundary violated';
 END IF;
END$$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION fixture_issuer;
DO $$BEGIN
 IF has_function_privilege('fixture_private.acquire()','EXECUTE')
 OR pg_has_role('fixture_broker','MEMBER') OR pg_has_role('fixture_admin','MEMBER')
 OR pg_has_role('fixture_release','MEMBER') THEN
  RAISE EXCEPTION 'Issuer boundary violated';
 END IF;
 INSERT INTO fixture_private.permits VALUES (2);
END$$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
