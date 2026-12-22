-- Run before AND after the approved provider operation; no missing-role casts.
SELECT jsonb_build_object(
  'observed_at', clock_timestamp(),
  'current_user', current_user, 'session_user', session_user,
  'cli_roles', (SELECT coalesce(jsonb_agg(jsonb_build_object('oid',oid,'name',rolname) ORDER BY oid),'[]'::jsonb) FROM pg_roles WHERE rolname LIKE 'cli_login_%'),
  'obsolete_oid_present', EXISTS(SELECT 1 FROM pg_roles WHERE oid=196434),
  'obsolete_memberships', (SELECT count(*) FROM pg_auth_members WHERE member=196434 OR roleid=196434 OR grantor=196434),
  'administrators', (SELECT jsonb_agg(jsonb_build_object('oid',oid,'name',rolname,'login',rolcanlogin,'super',rolsuper,'bypassrls',rolbypassrls,'createrole',rolcreaterole,'createdb',rolcreatedb,'replication',rolreplication,'inherit',rolinherit,'valid_until',rolvaliduntil) ORDER BY oid) FROM pg_roles WHERE rolname IN ('postgres','supabase_admin')),
  'admin_memberships_excluding_obsolete_cli', (SELECT coalesce(jsonb_agg(jsonb_build_object('roleid',roleid,'member',member,'grantor',grantor,'admin',admin_option,'inherit',inherit_option,'set',set_option) ORDER BY roleid,member,grantor),'[]'::jsonb) FROM pg_auth_members WHERE (member IN (10,16384) OR roleid IN (10,16384)) AND member<>196434 AND roleid<>196434 AND grantor<>196434),
  'grant1_roles', (SELECT count(*) FROM pg_roles WHERE rolname IN ('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
) AS administrator_access_check;


