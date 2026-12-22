-- READ ONLY. Supply exact authorized nh_organization_id, organization_id and
-- business_context_id via psql variables. This file never changes controls.
BEGIN READ ONLY;
SELECT jsonb_build_object(
 'server_version',current_setting('server_version'),
 'target_context_exists',EXISTS(SELECT 1 FROM public.tracekit_business_contexts WHERE id=:'business_context_id' AND organization_id=:'organization_id'::uuid AND status='active'),
 'nh_connections',(SELECT jsonb_agg(v) FROM(SELECT provider,status,count(*) AS connections FROM public.commerce_provider_connections WHERE organization_id=:'nh_organization_id'::uuid AND provider IN('paypal','nmi') GROUP BY provider,status ORDER BY provider,status)v),
 'nh_active_bindings',(SELECT count(*) FROM public.commerce_provider_account_bindings WHERE organization_id=:'nh_organization_id'::uuid AND provider IN('paypal','nmi') AND state='active'),
 'nh_registry_sha256',(SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(c) ORDER BY id)::text,'[]'),'UTF8')),'hex') FROM public.commerce_provider_connections c WHERE organization_id=:'nh_organization_id'::uuid AND provider IN('paypal','nmi')),
 'nh_bindings_sha256',(SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(b) ORDER BY id)::text,'[]'),'UTF8')),'hex') FROM public.commerce_provider_account_bindings b WHERE organization_id=:'nh_organization_id'::uuid AND provider IN('paypal','nmi')),
 'existing_target_controls',(SELECT jsonb_agg(jsonb_build_object('capability',capability,'activation_state',activation_state)) FROM public.tracekit_production_controls WHERE organization_id=:'organization_id'::uuid AND capability IN('commerce_scheduler','commerce_deep_reconciliation')),
 'canonical_publication_view_present',to_regclass('public.tracekit_financial_published_orders') IS NOT NULL,
 'lease_constraint',(SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='commerce_sync_schedules_lease_check' AND conrelid='public.commerce_sync_schedules'::regclass),
 'payment_functions',(SELECT coalesce(jsonb_object_agg(proname,jsonb_build_object('source_sha256',encode(sha256(convert_to(prosrc,'UTF8')),'hex'),'security_definer',prosecdef,'browser_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'))),'{}') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND proname IN('payment_require_actor','payment_onboard_connection','payment_claim_schedule','payment_commit_page','payment_retain_evidence','payment_manage_connection','payment_fail_page','payment_link_canonical_event','payment_canonical_events'))
);
ROLLBACK;
