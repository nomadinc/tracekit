SELECT jsonb_build_object(
'observed_at',clock_timestamp(),
'roles',(SELECT jsonb_agg(jsonb_build_object('oid',oid,'name',rolname,'super',rolsuper,'inherit',rolinherit,'createrole',rolcreaterole,'createdb',rolcreatedb,'login',rolcanlogin,'replication',rolreplication,'bypassrls',rolbypassrls,'connlimit',rolconnlimit,'validuntil',rolvaliduntil,'config_digest',md5(coalesce(rolconfig::text,''))) ORDER BY oid) FROM pg_roles WHERE oid<>196434),
'memberships',(SELECT jsonb_agg(jsonb_build_object('roleid',roleid,'member',member,'grantor',grantor,'admin',admin_option,'inherit',inherit_option,'set',set_option) ORDER BY roleid,member,grantor) FROM pg_auth_members WHERE roleid<>196434 AND member<>196434 AND grantor<>196434),
'object_security_fingerprint',(SELECT md5(string_agg(v,E'\n' ORDER BY v)) FROM(
SELECT jsonb_build_array('schema',oid,nspname,nspowner,nspacl)::text v FROM pg_namespace
UNION ALL SELECT jsonb_build_array('relation',oid,relnamespace,relname,relkind,relowner,relacl,relrowsecurity,relforcerowsecurity)::text FROM pg_class WHERE relnamespace NOT IN(SELECT oid FROM pg_namespace WHERE nspname LIKE 'pg_temp_%' OR nspname LIKE 'pg_toast_temp_%')
UNION ALL SELECT jsonb_build_array('function',oid,pronamespace,proname,proowner,proacl,prosecdef,proconfig)::text FROM pg_proc
UNION ALL SELECT jsonb_build_array('policy',oid,polrelid,polname,polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid))::text FROM pg_policy
) items)
) AS collateral_baseline;
