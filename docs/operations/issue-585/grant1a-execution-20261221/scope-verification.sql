WITH chosen AS (SELECT oid,rolname FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
SELECT jsonb_build_object(
'observed_at',clock_timestamp(),
'database_acl',(SELECT jsonb_agg(jsonb_build_object('database',d.datname,'role',r.rolname,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY r.rolname,a.privilege_type) FROM pg_database d CROSS JOIN LATERAL aclexplode(d.datacl) a JOIN chosen r ON r.oid=a.grantee WHERE d.datname='postgres'),
'owned_relations',(SELECT count(*) FROM pg_class WHERE relowner IN(SELECT oid FROM chosen)),
'owned_functions',(SELECT count(*) FROM pg_proc WHERE proowner IN(SELECT oid FROM chosen)),
'owned_schemas',(SELECT count(*) FROM pg_namespace WHERE nspowner IN(SELECT oid FROM chosen)),
'explicit_relation_acl',(SELECT count(*) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE a.grantee IN(SELECT oid FROM chosen)),
'explicit_function_acl',(SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE a.grantee IN(SELECT oid FROM chosen)),
'explicit_schema_acl',(SELECT count(*) FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a WHERE a.grantee IN(SELECT oid FROM chosen)),
'role_password_null_check_available',has_column_privilege(current_user,'pg_authid','rolpassword','SELECT')
) AS inactive_scope_verification;
