-- READ ONLY; role settings and exact graph evidence AFTER separately approved Grant1A.
SELECT jsonb_build_object(
'observed_at',clock_timestamp(),
'current_user',current_user,'session_user',session_user,
'cli_roles',(SELECT count(*) FROM pg_roles WHERE rolname LIKE 'cli_login_%'),
'incoming_postgres_memberships',(SELECT count(*) FROM pg_auth_members WHERE roleid='postgres'::regrole),
'roles',(SELECT jsonb_agg(jsonb_build_object('oid',oid,'name',rolname,'login',rolcanlogin,'inherit',rolinherit,'super',rolsuper,'bypassrls',rolbypassrls,'createrole',rolcreaterole,'createdb',rolcreatedb,'replication',rolreplication,'connlimit',rolconnlimit,'valid_until',rolvaliduntil,'settings',rolconfig) ORDER BY rolname) FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')),
'edges',(SELECT jsonb_agg(jsonb_build_object('role_oid',roleid,'role',pg_get_userbyid(roleid),'member_oid',member,'member',pg_get_userbyid(member),'grantor_oid',grantor,'grantor',pg_get_userbyid(grantor),'admin',admin_option,'inherit',inherit_option,'set',set_option) ORDER BY roleid,member,grantor) FROM pg_auth_members WHERE roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')) OR member IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')))
) AS exact_created_identity_evidence;

