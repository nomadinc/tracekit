-- Fail-closed structural inspection. Exact installation fingerprint is separately
-- pinned in the owner-signed binding, including function body and role/ACL OIDs.
WITH f AS (SELECT p.*,r.rolname,r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication
 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
 WHERE p.oid=to_regprocedure('tracekit_issue585_lock.acquire()')),
s AS(SELECT * FROM pg_namespace WHERE nspname='tracekit_issue585_lock'),
t AS(SELECT * FROM pg_class WHERE oid=to_regclass('tracekit_issue585_lock.permits')),
relations AS(SELECT c.oid,c.relname,c.relowner,c.relacl,c.relkind,c.relispartition FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN('platform_orders','people','person_source_identities','commerce_source_mappings','commerce_evidence_records','commerce_sync_runs','commerce_sync_schedules','tracekit_context_publication_routes','tracekit_historical_publication_approvals','tracekit_published_orders')),
report AS(SELECT
 coalesce((SELECT prosecdef AND prorettype='void'::regtype AND pronargs=0 AND prokind='f'
 AND rolname='tracekit_issue585_lock_owner' AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
 AND proconfig=ARRAY['search_path=pg_catalog, pg_temp','row_security=on','lock_timeout=2s']
 AND (NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE
 (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
  OR m.member IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')))
 AND NOT(
  (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
   AND m.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
  OR(m.roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND m.member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator')
   AND m.grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option)))
 AND (SELECT count(*)=4 FROM pg_auth_members WHERE roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')) AND member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND grantor=10 AND admin_option AND NOT inherit_option AND NOT set_option)
 AND (SELECT count(*)=1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator') AND grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT admin_option AND NOT inherit_option AND set_option)
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 AND NOT pg_has_role('tracekit_issue585_release','postgres','MEMBER')
 AND NOT pg_has_role('tracekit_issue585_permit_operator','postgres','MEMBER')
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_permit_writer') AND rolcanlogin))
 AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a WHERE a.grantee NOT IN(proowner,(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_release')) OR a.is_grantable)
 AND has_function_privilege(session_user,oid,'EXECUTE') FROM f),false)
 AND session_user='tracekit_issue585_release'
 AND coalesce((SELECT NOT has_schema_privilege(session_user,oid,'CREATE') AND NOT has_schema_privilege('tracekit_issue585_lock_owner',oid,'CREATE') AND nspowner NOT IN((SELECT proowner FROM f),(SELECT oid FROM pg_roles WHERE rolname=session_user)) FROM s),false)
 AND coalesce((SELECT relowner NOT IN((SELECT proowner FROM f),(SELECT oid FROM pg_roles WHERE rolname=session_user))
 AND NOT has_table_privilege(session_user,oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 AND NOT has_any_column_privilege(session_user,oid,'SELECT,INSERT,UPDATE,REFERENCES')
 AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) a WHERE a.grantee NOT IN(relowner,(SELECT proowner FROM f),(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer')) OR a.is_grantable OR (a.grantee=(SELECT proowner FROM f) AND a.privilege_type<>'SELECT') OR (a.grantee=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND a.privilege_type NOT IN('SELECT','INSERT'))) FROM t),false)
 AND NOT EXISTS(SELECT 1 FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE c.attrelid=(SELECT oid FROM t) AND (a.grantee<>(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') OR c.attname<>'active' OR a.privilege_type<>'UPDATE' OR a.is_grantable))
 AND coalesce((SELECT NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AND NOT pg_has_role(session_user,oid,'MEMBER') AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) FROM pg_roles r WHERE rolname='tracekit_issue585_permit_writer'),false)
 AND (SELECT count(*)=10 AND bool_and(relkind='r' AND NOT relispartition AND has_table_privilege('tracekit_issue585_lock_owner',oid,'MAINTAIN') AND NOT has_any_column_privilege('tracekit_issue585_lock_owner',oid,'SELECT,INSERT,UPDATE,REFERENCES') AND NOT has_table_privilege('tracekit_issue585_lock_owner',oid,'DELETE,TRUNCATE,TRIGGER')) FROM relations)
 AND (SELECT bool_and(NOT has_table_privilege(session_user,oid,'MAINTAIN,UPDATE,DELETE,TRUNCATE')) FROM relations WHERE relname NOT IN('tracekit_context_publication_routes','tracekit_historical_publication_approvals','tracekit_published_orders')) AND NOT EXISTS(SELECT 1 FROM pg_inherits WHERE inhparent IN(SELECT oid FROM relations) OR inhrelid IN(SELECT oid FROM relations)) AS valid,
 jsonb_build_object('installation_memberships',(SELECT jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor) FROM pg_auth_members m WHERE m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))),'function',(SELECT jsonb_build_object('definition',pg_get_functiondef(oid),'owner',proowner,'acl',proacl,'config',proconfig) FROM f),'schema',(SELECT jsonb_build_object('oid',oid,'owner',nspowner,'acl',nspacl) FROM s),'permits',(SELECT jsonb_build_object('oid',oid,'owner',relowner,'acl',relacl) FROM t),'permit_writer',(SELECT jsonb_build_object('oid',oid,'name',rolname,'members',(SELECT jsonb_agg(to_jsonb(m) ORDER BY member) FROM pg_auth_members m WHERE m.roleid=r.oid)) FROM pg_roles r WHERE rolname='tracekit_issue585_permit_writer'),'permit_columns',(SELECT jsonb_agg(jsonb_build_object('name',attname,'type',atttypid,'notnull',attnotnull,'acl',attacl) ORDER BY attnum) FROM pg_attribute WHERE attrelid=(SELECT oid FROM t) AND attnum>0 AND NOT attisdropped),'permit_constraints',(SELECT jsonb_agg(pg_get_constraintdef(oid) ORDER BY conname) FROM pg_constraint WHERE conrelid=(SELECT oid FROM t)),'permit_triggers',(SELECT jsonb_agg(jsonb_build_object('definition',pg_get_triggerdef(oid),'enabled',tgenabled) ORDER BY tgname) FROM pg_trigger WHERE tgrelid=(SELECT oid FROM t)),'relations',(SELECT jsonb_agg(to_jsonb(relations) ORDER BY oid) FROM relations)) AS catalog)
SELECT jsonb_build_object('valid',valid,'fingerprint',encode(sha256(convert_to(catalog::text,'UTF8')),'hex')) FROM report;
