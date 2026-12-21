-- READ ONLY, AFTER separately authorized unseeded schema installation.
SELECT jsonb_build_object(
'observed_at',clock_timestamp(),'current_user',current_user,'session_user',session_user,
'rows',jsonb_build_object('routes',(SELECT count(*) FROM public.tracekit_context_publication_routes),'approvals',(SELECT count(*) FROM public.tracekit_historical_publication_approvals),'orders',(SELECT count(*) FROM public.tracekit_published_orders),'journey_records',(SELECT count(*) FROM public.tracekit_published_journey_records)),
'tables',(SELECT jsonb_agg(jsonb_build_object('name',relname,'owner',pg_get_userbyid(relowner),'rls',relrowsecurity,'force_rls',relforcerowsecurity) ORDER BY relname) FROM pg_class WHERE oid IN('public.tracekit_context_publication_routes'::regclass,'public.tracekit_historical_publication_approvals'::regclass,'public.tracekit_published_orders'::regclass,'public.tracekit_published_journey_records'::regclass)),
'views',(SELECT jsonb_agg(jsonb_build_object('name',relname,'options',reloptions) ORDER BY relname) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN('tracekit_active_publication_routes','tracekit_current_published_orders','tracekit_publication_people','tracekit_explorer_published_people','tracekit_explorer_published_orders','tracekit_explorer_published_journeys','tracekit_explorer_published_journey_events','tracekit_financial_published_orders','tracekit_financial_publication_gaps')),
'functions',(SELECT jsonb_agg(jsonb_build_object('name',proname,'owner',pg_get_userbyid(proowner),'security_definer',prosecdef,'config',proconfig,'acl',proacl,'body_digest',md5(prosrc)) ORDER BY proname) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN('tracekit_latch_publication_route','tracekit_publish_commerce_order')),
'foreign_keys',(SELECT jsonb_agg(jsonb_build_object('name',conname,'table',conrelid::regclass::text,'validated',convalidated,'definition',pg_get_constraintdef(oid)) ORDER BY conrelid,conname) FROM pg_constraint WHERE contype='f' AND conrelid IN('public.tracekit_context_publication_routes'::regclass,'public.tracekit_historical_publication_approvals'::regclass,'public.tracekit_published_orders'::regclass,'public.tracekit_published_journey_records'::regclass)),
'anon_rpc_execute',has_function_privilege('anon','public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),
'authenticated_rpc_execute',has_function_privilege('authenticated','public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),
'service_rpc_execute',has_function_privilege('service_role','public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),
'service_route_insert',has_table_privilege('service_role','public.tracekit_context_publication_routes','INSERT'),
'service_route_update',has_table_privilege('service_role','public.tracekit_context_publication_routes','UPDATE'),
'private_schema',to_regnamespace('tracekit_issue585_lock')::text
) AS unseeded_installation;
SELECT version,name FROM supabase_migrations.schema_migrations
 WHERE name ILIKE '%business_context_publication%' OR version='20261211200000';

