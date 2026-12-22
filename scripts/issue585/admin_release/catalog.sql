-- READ ONLY. Administrator lane; no independent issuer claim or guard bypass.
WITH names(name) AS (VALUES ('platform_orders'),('people'),('person_source_identities'),('commerce_source_mappings'),('commerce_evidence_records'),('commerce_sync_runs'),('commerce_sync_schedules'),('tracekit_context_publication_routes'),('tracekit_historical_publication_approvals'),('tracekit_published_orders')),
rels AS (SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN names ON names.name=c.relname WHERE n.nspname='public')
SELECT jsonb_build_object(
'observed_at',clock_timestamp(), 'database',current_database(),'current_user',current_user,'session_user',session_user,
'operator_oid',(SELECT oid FROM pg_roles WHERE rolname=current_user),
'ordinary_trusted_admin',EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolcreaterole AND rolbypassrls),
'origin',current_setting('session_replication_role')='origin','row_security',current_setting('row_security')='on',
'version',current_setting('server_version_num')::int,
'ssl',(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),
'private_guard_absent',to_regnamespace('tracekit_issue585_lock') IS NULL,
'inactive_roles',(SELECT count(*)=4 AND bool_and(NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication) FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')),
'obsolete_cli_absent',NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cli_login_postgres'),
'publication_rls',(SELECT count(*)=4 AND bool_and(relrowsecurity) FROM pg_class WHERE oid IN('public.tracekit_context_publication_routes'::regclass,'public.tracekit_historical_publication_approvals'::regclass,'public.tracekit_published_orders'::regclass,'public.tracekit_published_journey_records'::regclass)),
'publisher_body',(SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex')='a3e00da13d5b58ededea326aebe9aa7ccc9eb5c4dee052ecf35023395ef6c43a' FROM pg_proc WHERE oid='public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)'::regprocedure),
'owner_relations',(SELECT count(*)=10 AND bool_and(relkind='r' AND NOT relispartition AND relowner='postgres'::regrole) FROM rels),
'service_acl_normalized',NOT has_table_privilege('service_role','public.tracekit_context_publication_routes','INSERT,UPDATE,DELETE,TRUNCATE,MAINTAIN') AND NOT has_table_privilege('service_role','public.tracekit_historical_publication_approvals','INSERT,UPDATE,DELETE,TRUNCATE,MAINTAIN') AND NOT has_table_privilege('service_role','public.tracekit_published_orders','DELETE,TRUNCATE,MAINTAIN'),
'role_boundary',(NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE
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
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_permit_writer') AND rolcanlogin)),
'writer_hold',(SELECT count(*)=3 AND NOT coalesce(bool_or(enabled OR lease_owner IS NOT NULL OR lease_expires_at IS NOT NULL),false) FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26') AND NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND status IN('queued','running')),
'fingerprint',(SELECT encode(sha256(convert_to(jsonb_build_object(
 'relations',(SELECT jsonb_agg(jsonb_build_object('oid',oid,'name',relname,'owner',relowner,'acl',relacl,'rls',relrowsecurity,'force_rls',relforcerowsecurity) ORDER BY oid) FROM rels),
 'indexes',(SELECT jsonb_agg(jsonb_build_object('index',i.indexrelid,'valid',i.indisvalid,'ready',i.indisready,'definition',pg_get_indexdef(i.indexrelid)) ORDER BY i.indexrelid) FROM pg_index i WHERE i.indrelid IN(SELECT oid FROM rels)),
 'constraints',(SELECT jsonb_agg(jsonb_build_object('oid',c.oid,'valid',c.convalidated,'definition',pg_get_constraintdef(c.oid)) ORDER BY c.oid) FROM pg_constraint c WHERE c.conrelid IN(SELECT oid FROM rels)),
 'triggers',(SELECT jsonb_agg(jsonb_build_object('oid',t.oid,'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid)) ORDER BY t.oid) FROM pg_trigger t WHERE t.tgrelid IN(SELECT oid FROM rels)),
 'memberships',(SELECT jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor) FROM pg_auth_members m),
 'roles',(SELECT jsonb_agg(jsonb_build_object('oid',oid,'name',rolname,'login',rolcanlogin,'super',rolsuper,'bypass',rolbypassrls,'createrole',rolcreaterole,'createdb',rolcreatedb,'replication',rolreplication) ORDER BY oid) FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
)::text,'UTF8')),'hex'))
) AS administrator_preflight;
