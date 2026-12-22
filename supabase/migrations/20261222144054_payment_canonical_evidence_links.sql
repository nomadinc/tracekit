-- Link qualified processor corroboration to the EXISTING canonical event.
-- No new monetary row: replayed corroboration cannot create a second refund
-- or fee. Cross-provider mirrors without exact canonical lineage stay held.
CREATE FUNCTION public.payment_link_canonical_event(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_connection uuid,p_observation uuid,p_event uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; t public.payment_transactions%ROWTYPE; e public.conversions%ROWTYPE; m public.commerce_source_mappings%ROWTYPE; expected_kind text; external_id text;
BEGIN
 a:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 IF to_regclass('public.tracekit_financial_published_orders') IS NULL THEN RAISE EXCEPTION 'payment_canonical_publication_unavailable'; END IF;
 IF nullif(btrim(p_reason),'') IS NULL OR length(p_reason)>1000 OR NOT public.financial_reconciliation_metadata_is_safe(jsonb_build_object('reason',p_reason))
 THEN RAISE EXCEPTION 'payment_reconciliation_reason_invalid'; END IF;
 -- Lock the scoped observation first; repeated/concurrent decisions converge.
 SELECT t0.* INTO t FROM public.payment_transactions t0
 JOIN public.commerce_provider_accounts pa ON pa.id=t0.provider_account_id AND pa.connection_id=t0.connection_id AND pa.organization_id=t0.organization_id
 JOIN public.commerce_provider_connections c ON c.id=pa.connection_id AND c.organization_id=pa.organization_id
 JOIN public.commerce_provider_account_bindings b ON b.provider_account_id=pa.id AND b.connection_id=c.id AND b.organization_id=c.organization_id AND b.state='active'
 WHERE t0.id=p_observation AND t0.organization_id=p_org AND t0.connection_id=p_connection AND t0.business_context_id=p_context
 AND c.account_id=a AND c.metadata->>'payment_onboarding_version'='1' AND pa.metadata->>'payment_context_id'=p_context
 FOR UPDATE OF t0;
 IF NOT FOUND OR t.qualification IS DISTINCT FROM 'processor_evidence' OR t.amount IS NULL OR t.currency IS NULL OR t.transaction_ts IS NULL
 THEN RAISE EXCEPTION 'payment_reconciliation_scope_denied' USING ERRCODE='42501'; END IF;
 SELECT provider_account_external_id INTO external_id FROM public.commerce_provider_accounts WHERE id=t.provider_account_id AND organization_id=p_org AND connection_id=p_connection;
 expected_kind:=CASE t.event_type WHEN 'payment' THEN 'sale' WHEN 'refund' THEN 'refund' WHEN 'processor_fee' THEN 'processor_fee'
 WHEN 'chargeback' THEN 'chargeback' WHEN 'chargeback_reversal' THEN 'chargeback_reversal' END;
 -- Explicit operator-confirmed immutable fact identity, not amount/date guessing.
 -- An existing same-context canonical event remains its sole monetary authority.
 SELECT e0.* INTO e FROM public.conversions e0 JOIN public.platform_orders o ON o.canonical_order_id=e0.canonical_order_id
 AND o.organization_id=e0.organization_id AND o.account_id=e0.account_id
 WHERE e0.id=p_event AND e0.organization_id=p_org AND e0.account_id=a AND e0.workspace_id=p_org::text
 AND o.business_context_id=p_context
 AND (o.platform IS DISTINCT FROM 'next29' OR EXISTS(SELECT 1 FROM public.tracekit_financial_published_orders published WHERE published.canonical_order_id=o.canonical_order_id AND published.organization_id=p_org AND published.business_context_id=p_context)) FOR SHARE OF e0,o;
 IF NOT FOUND OR expected_kind IS NULL OR e.ledger_type IS DISTINCT FROM expected_kind OR e.amount IS DISTINCT FROM t.amount
 OR e.currency IS DISTINCT FROM t.currency
 OR e.platform IS DISTINCT FROM t.platform OR e.processor_account_id IS DISTINCT FROM external_id
 OR NOT coalesce((e.source_event_id=t.source_event_id OR (t.event_type<>'processor_fee' AND e.transaction_id=t.raw_json->>'provider_transaction_id')),false)
 OR coalesce(e.data_quality_state,'') NOT IN('observed','verified') OR coalesce(e.reconciliation_state,'') NOT IN('observed','reconciled')
 THEN RAISE EXCEPTION 'payment_canonical_fact_conflict' USING ERRCODE='23514'; END IF;
 SELECT * INTO m FROM public.commerce_source_mappings WHERE organization_id=p_org AND connection_id=p_connection
 AND provider_account_id=t.provider_account_id AND source_object_type='payment_observation' AND source_object_id=t.source_event_id FOR UPDATE;
 IF FOUND THEN
  IF m.canonical_object_id<>p_event OR m.canonical_object_type<>'financial_event' OR m.state<>'active' OR m.mapping_version<>'payment-canonical-v1'
  OR m.payload_hash<>t.financial_fingerprint THEN RAISE EXCEPTION 'payment_canonical_mapping_conflict' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('canonicalEventId',e.id,'reused',true,'economicWrites',0);
 END IF;
 INSERT INTO public.commerce_source_mappings(organization_id,connection_id,provider_account_id,source_object_type,source_object_id,
 canonical_object_type,canonical_object_id,first_seen_at,last_seen_at,source_created_at,payload_hash,mapping_version,state,metadata)
 VALUES(p_org,p_connection,t.provider_account_id,'payment_observation',t.source_event_id,'financial_event',e.id,now(),now(),t.transaction_ts,
 t.financial_fingerprint,'payment-canonical-v1','active',jsonb_build_object('business_context_id',p_context,'actor_user_id',p_actor,'reason',btrim(p_reason),'authority','canonical_corroboration','salesRevenue',false));
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,a,p_org,'payment.canonical_event_linked','conversion',e.id::text,'success','financials.reconcile',gen_random_uuid()::text,
 jsonb_build_object('business_context_id',p_context,'observation_id',t.id,'connection_id',p_connection,'economic_writes',0));
 RETURN jsonb_build_object('canonicalEventId',e.id,'reused',false,'economicWrites',0);
END $$;
REVOKE ALL ON FUNCTION public.payment_link_canonical_event(uuid,text,uuid,uuid,text,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_link_canonical_event(uuid,text,uuid,uuid,text,uuid,uuid,uuid,text) TO service_role;

-- Reuse canonical financial rows for the authorized detail/report surface. This
-- is a provenance join, not a parallel calculation engine or revenue projection.
CREATE FUNCTION public.payment_canonical_events(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; result jsonb;
BEGIN
 a:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.view');
 IF to_regclass('public.tracekit_financial_published_orders') IS NULL THEN RAISE EXCEPTION 'payment_canonical_publication_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(v)),'[]'::jsonb) INTO result FROM (
 SELECT t.id observation_id,t.source_event_id,e.id canonical_event_id,e.ledger_type,e.amount::text amount,e.currency,e.occurred_at,e.canonical_order_id,
 e.reconciliation_state,e.data_quality_state
 FROM public.payment_transactions t JOIN public.commerce_source_mappings m ON m.organization_id=t.organization_id AND m.connection_id=t.connection_id
 AND m.provider_account_id=t.provider_account_id AND m.source_object_type='payment_observation' AND m.source_object_id=t.source_event_id
 AND m.canonical_object_type='financial_event' AND m.state='active' AND m.mapping_version='payment-canonical-v1' AND m.payload_hash=t.financial_fingerprint
 JOIN public.conversions e ON e.id=m.canonical_object_id AND e.organization_id=t.organization_id AND e.account_id=a AND e.workspace_id=p_org::text
 JOIN public.platform_orders o ON o.canonical_order_id=e.canonical_order_id AND o.organization_id=e.organization_id AND o.account_id=e.account_id
 WHERE t.organization_id=p_org AND t.connection_id=p_connection AND t.business_context_id=p_context AND o.business_context_id=p_context
 AND (o.platform IS DISTINCT FROM 'next29' OR EXISTS(SELECT 1 FROM public.tracekit_financial_published_orders published WHERE published.canonical_order_id=o.canonical_order_id AND published.organization_id=p_org AND published.business_context_id=p_context))
 AND t.qualification='processor_evidence' AND t.amount=e.amount AND t.currency=e.currency
 AND e.platform=t.platform AND (e.source_event_id=t.source_event_id OR (t.event_type<>'processor_fee' AND e.transaction_id=t.raw_json->>'provider_transaction_id'))
 AND EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa WHERE pa.id=t.provider_account_id AND pa.connection_id=t.connection_id AND pa.organization_id=t.organization_id AND pa.provider_account_external_id=e.processor_account_id)
 AND e.ledger_type=CASE t.event_type WHEN 'payment' THEN 'sale' WHEN 'refund' THEN 'refund' WHEN 'processor_fee' THEN 'processor_fee'
 WHEN 'chargeback' THEN 'chargeback' WHEN 'chargeback_reversal' THEN 'chargeback_reversal' END
 AND e.data_quality_state IN('observed','verified') AND e.reconciliation_state IN('observed','reconciled')
 ORDER BY t.created_at DESC LIMIT 100) v;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.payment_canonical_events(uuid,text,uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_canonical_events(uuid,text,uuid,uuid,text,uuid) TO service_role;

-- PayPal documents up to three hours of reporting visibility delay. Four-hour
-- overlap prevents a transaction first appearing after one hour being skipped.
CREATE OR REPLACE FUNCTION public.payment_claim_schedule(p_schedule uuid,p_owner text,p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; k uuid; run_id uuid; cursor_value jsonb;
BEGIN
 IF nullif(p_owner,'') IS NULL OR p_now IS NULL THEN RAISE EXCEPTION 'payment_lease_invalid'; END IF;
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR s.activation_state<>'enabled' OR s.next_overlap_at>p_now
 OR s.payment_attempts>=4 OR (s.lease_owner IS NOT NULL AND s.lease_expires_at>p_now) OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id) THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=s.connection_id AND organization_id=s.organization_id
 AND account_id=s.account_id AND status='connected' AND provider IN('paypal','nmi','stripe') AND metadata->>'payment_onboarding_version'='1' FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=s.provider_account_id AND connection_id=c.id AND organization_id=c.organization_id AND status='active' FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_contexts WHERE id=pa.metadata->>'payment_context_id' AND organization_id=c.organization_id AND account_id=c.account_id AND status='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings b WHERE b.connection_id=c.id AND b.provider_account_id=pa.id AND b.organization_id=c.organization_id AND b.account_id=c.account_id AND b.external_account_id=pa.provider_account_external_id AND b.provider=c.provider AND b.state='active')
 THEN RETURN NULL; END IF;
 SELECT id INTO k FROM public.commerce_provider_credentials WHERE connection_id=c.id AND organization_id=c.organization_id AND credential_type='api_key' AND revoked_at IS NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 cursor_value:=CASE WHEN s.resume_cursor IS NOT NULL THEN s.resume_cursor::jsonb ELSE jsonb_build_object(
 'from',greatest((pa.metadata->>'payment_import_from')::timestamptz,coalesce(s.successful_through_at-CASE WHEN c.provider='paypal' THEN interval '4 hours' ELSE interval '1 hour' END,(pa.metadata->>'payment_import_from')::timestamptz)),
 'to',least(p_now,greatest((pa.metadata->>'payment_import_from')::timestamptz,coalesce(s.successful_through_at-CASE WHEN c.provider='paypal' THEN interval '4 hours' ELSE interval '1 hour' END,(pa.metadata->>'payment_import_from')::timestamptz))+interval '1 day'),
 'page',1,'after',NULL) END;
 UPDATE public.commerce_sync_runs SET status='failed',completed_at=p_now,last_error_code='payment_lease_expired'
 WHERE connection_id=c.id AND organization_id=c.organization_id AND provider_account_id=pa.id AND sync_type='payment_transactions'
 AND status='running' AND metadata->>'schedule_id'=s.id::text;
 UPDATE public.commerce_sync_schedules SET lease_owner=p_owner,lease_expires_at=p_now+interval '5 minutes',lease_heartbeat_at=p_now,last_enqueued_at=p_now,payment_attempts=payment_attempts+1,
 active_window_start_at=(cursor_value->>'from')::timestamptz,active_window_end_at=(cursor_value->>'to')::timestamptz,resume_cursor=cursor_value::text WHERE id=s.id;
 INSERT INTO public.commerce_sync_runs(organization_id,connection_id,provider_account_id,sync_type,mode,status,started_at,metadata)
 VALUES(c.organization_id,c.id,pa.id,'payment_transactions','reconciliation','running',p_now,jsonb_build_object('schedule_id',s.id,'version_id',k)) RETURNING id INTO run_id;
 RETURN jsonb_build_object('scheduleId',s.id,'runId',run_id,'leaseOwner',p_owner,'credentialId',k,'cursor',cursor_value,
 'scope',jsonb_build_object('accountId',c.account_id,'organizationId',c.organization_id,'connectionId',c.id,'providerAccountId',pa.id,
 'businessContextId',pa.metadata->>'payment_context_id','externalAccountId',pa.metadata->>'payment_external_id','provider',c.provider,
 'environment',CASE WHEN c.environment='production' THEN 'live' ELSE 'sandbox' END));
END $$;
