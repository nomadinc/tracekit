SELECT jsonb_build_object(
'observed_at',clock_timestamp(),'database',current_database(),'current_user',current_user,'session_user',session_user,'version',current_setting('server_version_num'),
'cli_roles',(SELECT coalesce(jsonb_agg(jsonb_build_object('oid',oid,'name',rolname)),'[]'::jsonb) FROM pg_roles WHERE rolname LIKE 'cli_login_%'),
'obsolete_oid_present',EXISTS(SELECT 1 FROM pg_roles WHERE oid=196434),
'incoming_postgres_memberships',(SELECT coalesce(jsonb_agg(jsonb_build_object('roleid',roleid,'member',member,'grantor',grantor,'admin',admin_option,'inherit',inherit_option,'set',set_option)),'[]'::jsonb) FROM pg_auth_members WHERE roleid='postgres'::regrole),
'grant1a_roles',(SELECT coalesce(jsonb_agg(jsonb_build_object('oid',oid,'name',rolname)),'[]'::jsonb) FROM pg_roles WHERE rolname IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')),
'operator',(SELECT jsonb_build_object('oid',oid,'name',rolname,'super',rolsuper,'createrole',rolcreaterole,'createdb',rolcreatedb,'bypassrls',rolbypassrls,'replication',rolreplication) FROM pg_roles WHERE rolname=current_user),
'bootstrap',(SELECT jsonb_build_object('oid',oid,'name',rolname,'super',rolsuper) FROM pg_roles WHERE rolname='supabase_admin'),
'exact_tenant_authority',EXISTS(SELECT 1 FROM public.commerce_provider_connections c JOIN public.commerce_provider_accounts a ON a.connection_id=c.id AND a.organization_id=c.organization_id JOIN public.tracekit_business_contexts b ON b.organization_id=c.organization_id AND b.account_id=c.account_id WHERE c.id='4e644c93-7839-4a82-8470-1c6f25825f26' AND c.organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND c.account_id='4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d' AND c.provider='next29' AND a.id='e7c2b1e5-8465-4341-8f8c-89bc05cca367' AND b.id='stem-labs-8f6bb14b'),
'proposed_role_sessions',(SELECT count(*) FROM pg_stat_activity WHERE usename IN('tracekit_issue585_release','tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
) AS precreation;
