-- Managed provider operator only; no source mutation. Safe inside install txn.
DO $$ DECLARE g name;
BEGIN
 IF current_database()<>'postgres' OR current_user<>pg_get_userbyid(10) OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) THEN RAISE EXCEPTION 'Managed privileged role cleanup required'; END IF;
 FOR g IN SELECT pg_get_userbyid(a.grantor) FROM pg_auth_members a WHERE a.roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_lock_owner') AND a.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') LOOP
  EXECUTE format('REVOKE tracekit_issue585_lock_owner FROM postgres GRANTED BY %I',g);
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_lock_owner')) THEN RAISE EXCEPTION 'Unexpected broker owner member; no automatic removal'; END IF;
END $$;
