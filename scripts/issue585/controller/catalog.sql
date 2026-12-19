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
 (SELECT count(*)=3 AND bool_and(proowner=10 AND prosecdef AND proconfig=ARRAY['search_path=pg_catalog','row_security=on']) FROM f)
 AND (SELECT count(*)=4 AND bool_and(tgenabled='O') FROM pg_trigger WHERE tgname='issue585_mutation_guard')
 AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='issue585_mutation_complete')
 AND NOT EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=(SELECT oid FROM pg_namespace WHERE nspname='tracekit_issue585_lock') AND proname='check_complete_mutation')
 AND NOT EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname='tracekit_issue585_lock') AND relname IN('mutation_plans','mutation_uses') AND (has_table_privilege('tracekit_issue585_release',oid,'INSERT,UPDATE,DELETE') OR EXISTS(SELECT 1 FROM aclexplode(relacl) WHERE grantee=0 AND privilege_type IN('INSERT','UPDATE','DELETE')))),
 'fingerprint',encode(sha256(convert_to(body::text,'UTF8')),'hex')) FROM data;
