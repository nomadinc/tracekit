BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
WITH objects AS (
 SELECT 'relation' kind,c.oid::text identity,jsonb_build_object('schema',n.nspname,'name',c.relname,'kind',c.relkind,'owner',c.relowner,'acl',c.relacl,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'options',c.reloptions,'definition',CASE WHEN c.relkind IN ('v','m') THEN pg_get_viewdef(c.oid,true) WHEN c.relkind='i' THEN pg_get_indexdef(c.oid) ELSE NULL END) value
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
 UNION ALL SELECT 'column',a.attrelid::text||':'||a.attnum,jsonb_build_object('name',a.attname,'type',a.atttypid,'modifier',a.atttypmod,'notnull',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid),'acl',a.attacl)
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'function',p.oid::text,jsonb_build_object('owner',p.proowner,'acl',p.proacl,'config',p.proconfig,'security_definer',p.prosecdef,'definition',pg_get_functiondef(p.oid))
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p')
 UNION ALL SELECT 'constraint',c.oid::text,jsonb_build_object('name',c.conname,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid,true)) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public'
 UNION ALL SELECT 'trigger',t.oid::text,jsonb_build_object('enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid,true)) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
 UNION ALL SELECT 'policy',p.oid::text,jsonb_build_object('name',p.polname,'table',p.polrelid,'command',p.polcmd,'roles',p.polroles,'permissive',p.polpermissive,'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid)) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
), manifest AS (
 SELECT jsonb_build_object('contract','tracekit-public-schema-and-migration-ledger-v1','database',current_database(),'public_objects',jsonb_agg(jsonb_build_object('kind',kind,'identity',identity,'value',value) ORDER BY kind,identity),'migration_ledger',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.version) FROM supabase_migrations.schema_migrations m)) payload FROM objects
)
SELECT now() observed_at,current_user,session_user,current_setting('server_version_num') server_version_num,encode(sha256(convert_to(payload::text,'UTF8')),'hex') schema_manifest_sha256,(SELECT count(*) FROM objects) catalog_objects,(SELECT count(*) FROM supabase_migrations.schema_migrations) migration_rows FROM manifest;
ROLLBACK;