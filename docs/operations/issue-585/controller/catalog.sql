-- Fixed, read-only replacement catalog. Sign resulting fingerprint AFTER separately
-- authorized installation. No unknown production catalog is approved in advance.
WITH f AS (
 SELECT p.oid,p.proname,p.proowner,p.prosecdef,p.proconfig,p.proacl,pg_get_functiondef(p.oid) definition
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='tracekit_issue585_lock' AND p.proname IN('effective_mutation_permit','guard_mutation','controller_complete')
), data AS (
 SELECT jsonb_build_object('functions',(SELECT jsonb_agg(jsonb_build_object('name',proname,'owner',pg_get_userbyid(proowner),'definer',prosecdef,'config',proconfig,'acl',proacl::text,'definition',definition) ORDER BY proname) FROM f),
 'triggers',(SELECT jsonb_agg(jsonb_build_object('name',tgname,'relation',tgrelid::regclass::text,'enabled',tgenabled,'definition',pg_get_triggerdef(oid)) ORDER BY tgrelid::regclass::text,tgname) FROM pg_trigger WHERE tgname IN('issue585_mutation_guard','issue585_mutation_complete')),
 'private_acl',(SELECT jsonb_agg(jsonb_build_object('table',relname,'owner',pg_get_userbyid(relowner),'acl',relacl::text) ORDER BY relname) FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname='tracekit_issue585_lock') AND relname IN('mutation_plans','mutation_uses')) ) body
)
SELECT jsonb_build_object('valid',
 (SELECT count(*)=3 AND bool_and(proowner=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND prosecdef AND proconfig=ARRAY['search_path=pg_catalog','row_security=on']) FROM f)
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
 AND (SELECT count(*)=4 AND bool_and(tgenabled='O') FROM pg_trigger WHERE tgname='issue585_mutation_guard')
 AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='issue585_mutation_complete')
 AND NOT EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=(SELECT oid FROM pg_namespace WHERE nspname='tracekit_issue585_lock') AND proname='check_complete_mutation')
 AND NOT EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname='tracekit_issue585_lock') AND relname IN('mutation_plans','mutation_uses') AND (has_table_privilege('tracekit_issue585_release',oid,'INSERT,UPDATE,DELETE') OR EXISTS(SELECT 1 FROM aclexplode(relacl) WHERE grantee=0 AND privilege_type IN('INSERT','UPDATE','DELETE')))),
 'fingerprint',encode(sha256(convert_to(body::text,'UTF8')),'hex')) FROM data;
