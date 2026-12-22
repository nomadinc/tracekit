-- Read-only metadata inventory. No customer contacts, payloads, secrets or money.
SELECT jsonb_build_object(
 'observed_at',clock_timestamp(),
 'accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'account_type',account_type,'status',status)),'[]') FROM tracekit_accounts),
 'organizations',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'account_id',owning_account_id,'status',status)),'[]') FROM tracekit_organizations),
 'contexts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'account_id',account_id,'organization_id',organization_id,'status',status)),'[]') FROM tracekit_business_contexts),
 'connections',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'account_id',account_id,'organization_id',organization_id,'provider',provider,'environment',environment,'status',status,'last_success_at',last_success_at,'last_error_at',last_error_at,'last_error_code',last_error_code)),'[]') FROM commerce_provider_connections),
 'provider_accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'connection_id',connection_id,'organization_id',organization_id,'status',status,'external_identity_sha256',encode(sha256(convert_to(provider_account_external_id,'UTF8')),'hex'))),'[]') FROM commerce_provider_accounts),
 'routes',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM tracekit_context_publication_routes r),
 'bindings',(SELECT coalesce(jsonb_agg(jsonb_build_object('organization_id',organization_id,'account_id',account_id,'business_context_id',business_context_id,'connection_id',connection_id,'provider_account_id',provider_account_id,'import_from',import_from,'authority_sha256',authority_sha256)),'[]') FROM tracekit_publication_onboarding_bindings),
 'financial_sources',(SELECT coalesce(jsonb_agg(jsonb_build_object('organization_id',organization_id,'account_id',account_id,'business_context_id',business_context_id,'connection_id',connection_id,'provider_account_id',provider_account_id,'provider',provider,'purpose',purpose,'origin_connection_id',origin_connection_id,'origin_provider_account_id',origin_provider_account_id,'verification_sha256',verification_sha256)),'[]') FROM tracekit_publication_financial_sources),
 'schedules',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'account_id',account_id,'organization_id',organization_id,'connection_id',connection_id,'provider_account_id',provider_account_id,'resource',resource,'enabled',enabled,'activation_state',activation_state,'next_overlap_at',next_overlap_at,'last_completed_at',last_completed_at,'last_failed_at',last_failed_at,'last_error_code',last_error_code,'lease_expires_at',lease_expires_at,'schedule_permitted',CASE WHEN resource='everflow_conversions' OR resource LIKE 'next29_%' THEN public.commerce_schedule_permitted(organization_id,connection_id) ELSE NULL END)),'[]') FROM commerce_sync_schedules),
 'controls',(SELECT coalesce(jsonb_agg(jsonb_build_object('organization_id',organization_id,'capability',capability,'activation_state',activation_state)),'[]') FROM tracekit_production_controls),
 'visibility',(SELECT coalesce(jsonb_agg(x),'[]') FROM (SELECT r.organization_id,r.account_id,r.business_context_id,r.connection_id,r.provider_account_id,r.enabled,
   (SELECT count(*) FROM tracekit_published_orders p WHERE (p.organization_id,p.connection_id,p.provider_account_id)=(r.organization_id,r.connection_id,r.provider_account_id)) AS stored_orders,
   (SELECT count(*) FROM tracekit_current_published_orders p WHERE (p.organization_id,p.connection_id,p.provider_account_id)=(r.organization_id,r.connection_id,r.provider_account_id)) AS current_orders,
   (SELECT count(DISTINCT p.person_id) FROM tracekit_current_published_orders p WHERE (p.organization_id,p.connection_id,p.provider_account_id)=(r.organization_id,r.connection_id,r.provider_account_id)) AS current_people
 FROM tracekit_context_publication_routes r)x),
 'duplicate_financial_events',(SELECT coalesce(jsonb_agg(x),'[]') FROM (SELECT platform,account_id,count(*) AS duplicate_groups FROM (
   SELECT platform,account_id,transaction_id,event_type FROM payment_transactions WHERE transaction_id IS NOT NULL AND event_type IS NOT NULL
   GROUP BY platform,account_id,transaction_id,event_type HAVING count(*)>1) d GROUP BY platform,account_id)x)
);
