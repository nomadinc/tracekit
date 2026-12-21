WITH target AS (SELECT oid FROM pg_roles WHERE rolname='cli_login_postgres'),
paths AS (
 WITH RECURSIVE walk AS (
 SELECT m.member AS origin,m.roleid AS target,ARRAY[m.member,m.roleid]::oid[] AS path,m.set_option AS all_set,m.inherit_option AS all_inherit FROM pg_auth_members m
 UNION ALL SELECT w.origin,m.roleid,w.path||m.roleid,w.all_set AND m.set_option,w.all_inherit AND m.inherit_option FROM walk w JOIN pg_auth_members m ON m.member=w.target WHERE NOT m.roleid=ANY(w.path)
 ) SELECT * FROM walk WHERE origin=(SELECT oid FROM target) OR target=(SELECT oid FROM target) OR target='postgres'::regrole
)
SELECT jsonb_build_object(
'observed_at',clock_timestamp(),'current_user',current_user,'session_user',session_user,'version',current_setting('server_version_num'),
'roles',(SELECT jsonb_agg(jsonb_build_object('oid',r.oid,'name',r.rolname,'login',r.rolcanlogin,'inherit_attribute',r.rolinherit,'super',r.rolsuper,'bypassrls',r.rolbypassrls,'createrole',r.rolcreaterole,'createdb',r.rolcreatedb,'replication',r.rolreplication,'connection_limit',r.rolconnlimit,'valid_until',r.rolvaliduntil,'operator_admin_on_role',pg_has_role(current_user,r.oid,'MEMBER WITH ADMIN OPTION')) ORDER BY r.oid) FROM pg_roles r WHERE r.rolname IN('postgres','supabase_admin') OR r.rolname LIKE 'cli_login_%'),
'edges',(SELECT jsonb_agg(jsonb_build_object('role_oid',m.roleid,'role',pg_get_userbyid(m.roleid),'member_oid',m.member,'member',pg_get_userbyid(m.member),'grantor_oid',m.grantor,'grantor',pg_get_userbyid(m.grantor),'admin',m.admin_option,'inherit',m.inherit_option,'set',m.set_option)) FROM pg_auth_members m WHERE m.roleid IN(SELECT oid FROM target) OR m.member IN(SELECT oid FROM target) OR m.roleid='postgres'::regrole),
'paths',(SELECT jsonb_agg(jsonb_build_object('origin',pg_get_userbyid(origin),'target',pg_get_userbyid(target),'path',(SELECT jsonb_agg(pg_get_userbyid(x)) FROM unnest(path) x),'all_set',all_set,'all_inherit',all_inherit)) FROM paths),
'effective',jsonb_build_object('can_set_postgres',pg_has_role('cli_login_postgres','postgres','SET'),'inherits_postgres',pg_has_role('cli_login_postgres','postgres','USAGE'),'connect',has_database_privilege('cli_login_postgres',current_database(),'CONNECT'),'create_database_objects',has_database_privilege('cli_login_postgres',current_database(),'CREATE'),'public_schema_create',has_schema_privilege('cli_login_postgres','public','CREATE'),'direct_order_select',has_table_privilege('cli_login_postgres','public.platform_orders','SELECT')),
'sessions',(SELECT jsonb_agg(jsonb_build_object('role',r.rolname,'sessions',(SELECT count(*) FROM pg_stat_activity a WHERE a.usesysid=r.oid),'active',(SELECT count(*) FROM pg_stat_activity a WHERE a.usesysid=r.oid AND a.state='active'),'oldest_backend_start',(SELECT min(backend_start) FROM pg_stat_activity a WHERE a.usesysid=r.oid))) FROM pg_roles r WHERE r.rolname LIKE 'cli_login_%'),
'dependencies',(SELECT jsonb_agg(jsonb_build_object('database_oid',x.dbid,'database',d.datname,'catalog',x.classid::regclass::text,'dependency_type',x.deptype,'count',x.n)) FROM (SELECT dbid,classid,deptype,count(*) n FROM pg_shdepend WHERE refclassid='pg_authid'::regclass AND refobjid IN(SELECT oid FROM target) GROUP BY dbid,classid,deptype) x LEFT JOIN pg_database d ON d.oid=x.dbid),
'owned_relations_current_db',(SELECT count(*) FROM pg_class WHERE relowner IN(SELECT oid FROM target)),
'owned_functions_current_db',(SELECT count(*) FROM pg_proc WHERE proowner IN(SELECT oid FROM target)),
'owned_schemas_current_db',(SELECT count(*) FROM pg_namespace WHERE nspowner IN(SELECT oid FROM target)),
'grant1_roles',(SELECT count(*) FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
) AS investigation;

