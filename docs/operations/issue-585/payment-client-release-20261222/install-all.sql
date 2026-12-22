-- PREPARED ONLY. Requires the exact separate owner grant; not an authorization mechanism.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL idle_in_transaction_session_timeout='15s';
DO $install_preflight$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_database()<>'postgres' OR (SELECT oid FROM pg_roles WHERE rolname=current_user)<>16384 THEN RAISE EXCEPTION 'installer identity drift'; END IF;
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261222122632') THEN RAISE EXCEPTION 'migration already recorded; reconcile, no retry'; END IF;
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261222144054') THEN RAISE EXCEPTION 'migration already recorded; reconcile, no retry'; END IF;
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261222154713') THEN RAISE EXCEPTION 'migration already recorded; reconcile, no retry'; END IF;
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261222163418') THEN RAISE EXCEPTION 'migration already recorded; reconcile, no retry'; END IF;
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261222170849') THEN RAISE EXCEPTION 'migration already recorded; reconcile, no retry'; END IF;
END $install_preflight$;

-- Exact accepted source supabase/migrations/20261222122632_shared_payment_provider_readiness.sql SHA256 8da516d1c71e61bdacdc076cccd7a2cd9f7fbbbbe89453771cd602553ba67e9d
-- Offline candidate. Additive opt-in: no existing connection, binding, credential,
-- scheduler control, financial row or legacy path is updated by this migration.
-- Reuses commerce control/evidence/schedules and payment_transactions.
ALTER TABLE public.payment_transactions
 ADD COLUMN IF NOT EXISTS organization_id uuid,
 ADD COLUMN IF NOT EXISTS connection_id uuid,
 ADD COLUMN IF NOT EXISTS provider_account_id uuid,
 ADD COLUMN IF NOT EXISTS business_context_id text,
 ADD COLUMN IF NOT EXISTS source_event_id text,
 ADD COLUMN IF NOT EXISTS financial_fingerprint text,
 ADD COLUMN IF NOT EXISTS evidence_id uuid,
 ADD COLUMN IF NOT EXISTS qualification text;
CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_scoped_event_uidx
 ON public.payment_transactions(organization_id,connection_id,provider_account_id,source_event_id)
 WHERE organization_id IS NOT NULL AND source_event_id IS NOT NULL;
ALTER TABLE public.commerce_sync_schedules ADD COLUMN IF NOT EXISTS payment_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.commerce_sync_schedules ADD COLUMN IF NOT EXISTS payment_initial_through timestamptz;
-- Preserve existing grants and unscoped legacy access, but never expose new scoped
-- processor evidence directly to browser roles. Server routes project permissions.
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_legacy_access_compatibility ON public.payment_transactions FOR ALL TO anon,authenticated
 USING(organization_id IS NULL) WITH CHECK(organization_id IS NULL);
CREATE POLICY payment_scoped_server_only ON public.payment_transactions AS RESTRICTIVE FOR ALL TO anon,authenticated
 USING(organization_id IS NULL) WITH CHECK(organization_id IS NULL);

-- Server-role only, SECURITY INVOKER: no new RLS bypass or browser write surface.
CREATE FUNCTION public.payment_require_actor(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_permission text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE m record; owner_account uuid;
BEGIN
 SELECT mm.*,r.role_key,r.permissions INTO m FROM public.tracekit_memberships mm
 JOIN public.tracekit_users u ON u.id=mm.user_id JOIN public.tracekit_roles r ON r.id=mm.role_id
 WHERE mm.id=p_membership AND mm.user_id=p_actor AND u.workos_user_id=p_identity
 AND u.status='active' AND mm.status='active' AND mm.effective_from<=now()
 AND (mm.effective_until IS NULL OR mm.effective_until>now()) FOR SHARE OF mm,u,r;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_authority_unavailable' USING ERRCODE='42501'; END IF;
 SELECT o.owning_account_id INTO owner_account FROM public.tracekit_organizations o
 JOIN public.tracekit_accounts a ON a.id=o.owning_account_id
 JOIN public.tracekit_business_contexts b ON b.organization_id=o.id AND b.account_id=o.owning_account_id
 WHERE o.id=p_org AND b.id=p_context AND o.status='active' AND a.status='active' AND b.status='active' FOR SHARE OF o,a,b;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_context_unavailable' USING ERRCODE='42501'; END IF;
 -- Normal client sessions must have an exact organization and context grant.
 IF m.organization_id IS DISTINCT FROM p_org OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_context_access
 WHERE membership_id=p_membership AND organization_id=p_org AND business_context_id=p_context AND status='active')
 THEN RAISE EXCEPTION 'payment_scope_denied' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_permission_overrides WHERE membership_id=p_membership
 AND capability=p_permission AND effect='deny' AND (organization_id IS NULL OR organization_id=p_org))
 OR NOT(p_permission=ANY(m.permissions) OR m.role_key IN('organization-owner','organization-admin')
 OR EXISTS(SELECT 1 FROM public.tracekit_permission_overrides WHERE membership_id=p_membership
 AND capability=p_permission AND effect='allow' AND (organization_id IS NULL OR organization_id=p_org)))
 THEN RAISE EXCEPTION 'payment_permission_denied' USING ERRCODE='42501'; END IF;
 RETURN owner_account;
END $$;

CREATE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities,now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation')) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;

-- A schedule is the existing durable checkpoint/lease. Only opt-in connections qualify.
CREATE FUNCTION public.payment_claim_schedule(p_schedule uuid,p_owner text,p_now timestamptz)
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
 'from',greatest((pa.metadata->>'payment_import_from')::timestamptz,coalesce(s.successful_through_at-interval '1 hour',(pa.metadata->>'payment_import_from')::timestamptz)),
 'to',least(p_now,greatest((pa.metadata->>'payment_import_from')::timestamptz,coalesce(s.successful_through_at-interval '1 hour',(pa.metadata->>'payment_import_from')::timestamptz))+interval '1 day'),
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

CREATE FUNCTION public.payment_commit_page(p_schedule uuid,p_owner text,p_run uuid,p_credential uuid,p_expected jsonb,p_next jsonb,p_evidence jsonb,p_rows jsonb,p_verification jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE; c public.commerce_provider_connections%ROWTYPE; pa public.commerce_provider_accounts%ROWTYPE;
 item jsonb; existing public.payment_transactions%ROWTYPE; evidence_uuid uuid; inserted_count integer:=0; updated_count integer:=0; context_id text;
BEGIN
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND OR s.lease_owner IS DISTINCT FROM p_owner OR s.lease_expires_at<=clock_timestamp()
 OR NOT s.enabled OR s.activation_state<>'enabled' OR s.resume_cursor::jsonb IS DISTINCT FROM p_expected
 OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id)
 THEN RAISE EXCEPTION 'payment_lease_or_checkpoint_conflict' USING ERRCODE='40001'; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=s.connection_id AND organization_id=s.organization_id AND account_id=s.account_id AND status='connected' AND metadata->>'payment_onboarding_version'='1' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_connection_unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=s.provider_account_id AND connection_id=c.id AND organization_id=c.organization_id AND status='active' FOR SHARE;
 context_id:=pa.metadata->>'payment_context_id';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_contexts WHERE id=context_id AND organization_id=c.organization_id AND account_id=c.account_id AND status='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE connection_id=c.id AND provider_account_id=pa.id AND organization_id=c.organization_id AND provider=c.provider AND external_account_id=pa.provider_account_external_id AND state='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE id=p_credential AND connection_id=c.id AND organization_id=c.organization_id AND credential_type='api_key' AND revoked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE id=p_run AND connection_id=c.id AND organization_id=c.organization_id AND provider_account_id=pa.id AND status='running' AND metadata->>'schedule_id'=s.id::text AND metadata->>'version_id'=p_credential::text)
 THEN RAISE EXCEPTION 'payment_binding_or_credential_changed' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows)>200 OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object'
 OR coalesce(p_evidence->>'payloadHash','')!~'^[a-f0-9]{64}$' OR coalesce(p_evidence->>'byteSize','')!~'^[0-9]{1,7}$' OR (p_evidence->>'byteSize')::bigint>4000000
 OR coalesce(p_evidence->>'storageReference','')<>'commerce-evidence/'||c.organization_id::text||'/'||c.id::text||'/'||pa.id::text||'/payment_page/'||(p_evidence->>'payloadHash')
 THEN RAISE EXCEPTION 'payment_page_invalid' USING ERRCODE='22023'; END IF;
 IF p_next IS NOT NULL AND p_next<>'null'::jsonb AND (jsonb_typeof(p_next) IS DISTINCT FROM 'object' OR NOT(p_next ?& ARRAY['from','to','page','after']) OR (p_next->>'from')::timestamptz<>(p_expected->>'from')::timestamptz
 OR (p_next->>'to')::timestamptz<>(p_expected->>'to')::timestamptz OR (p_next->>'page')::integer<>(p_expected->>'page')::integer+1)
 THEN RAISE EXCEPTION 'payment_cursor_invalid' USING ERRCODE='22023'; END IF;
 INSERT INTO public.commerce_evidence_records(organization_id,connection_id,provider_account_id,sync_run_id,source_object_type,source_object_id,payload_hash,
 storage_backend,storage_reference,content_type,byte_size,observed_at,normalizer_version,pii_classification,retention_policy)
 VALUES(c.organization_id,c.id,pa.id,p_run,'payment_page',p_evidence->>'payloadHash',p_evidence->>'payloadHash','object_storage',
 p_evidence->>'storageReference','application/json',(p_evidence->>'byteSize')::bigint,clock_timestamp(),'payment-v1','restricted','commerce-provider-raw-v1')
 ON CONFLICT DO NOTHING RETURNING id INTO evidence_uuid;
 IF evidence_uuid IS NULL THEN SELECT id INTO evidence_uuid FROM public.commerce_evidence_records WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_object_type='payment_page' AND payload_hash=p_evidence->>'payloadHash' AND deleted_at IS NULL; END IF;
 IF evidence_uuid IS NULL THEN RAISE EXCEPTION 'payment_evidence_unavailable'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF coalesce(item->>'salesRevenue','')<>'false' OR coalesce(item->>'kind','') NOT IN('payment','refund','processor_fee','chargeback','chargeback_reversal','unavailable')
  OR nullif(item->>'sourceEventId','') IS NULL OR nullif(item->>'transactionId','') IS NULL
  OR coalesce(item->>'fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(item->>'qualification','') NOT IN('processor_evidence','review_required')
  OR (item->>'amount' IS NOT NULL AND item->>'amount'!~'^-?[0-9]{1,20}(\.[0-9]{1,9})?$')
  OR (item->>'currency' IS NOT NULL AND item->>'currency'!~'^[A-Z]{3}$')
  OR (item->>'qualification'='processor_evidence' AND (item->>'amount' IS NULL OR item->>'currency' IS NULL OR item->>'occurredAt' IS NULL OR item->>'kind'='unavailable'))
  THEN RAISE EXCEPTION 'payment_observation_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.payment_transactions(workspace_id,platform,account_id,transaction_id,event_type,source_event_id,organization_id,connection_id,provider_account_id,business_context_id,
  parent_transaction_id,amount,currency,transaction_ts,raw_json,financial_fingerprint,evidence_id,qualification,match_status)
  VALUES(c.organization_id::text,c.provider,'payment:'||pa.id::text,item->>'sourceEventId',item->>'kind',item->>'sourceEventId',c.organization_id,c.id,pa.id,context_id,
  item->>'parentTransactionId',(item->>'amount')::numeric,item->>'currency',(item->>'occurredAt')::timestamptz,
  jsonb_build_object('provider_transaction_id',item->>'transactionId','salesRevenue',false),item->>'fingerprint',evidence_uuid,item->>'qualification','unmatched')
  ON CONFLICT(organization_id,connection_id,provider_account_id,source_event_id) WHERE organization_id IS NOT NULL AND source_event_id IS NOT NULL DO NOTHING;
  IF FOUND THEN inserted_count:=inserted_count+1; ELSE
   SELECT * INTO existing FROM public.payment_transactions WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_event_id=item->>'sourceEventId';
   IF existing.qualification='review_required' AND item->>'qualification'='processor_evidence'
    AND (existing.amount IS NULL OR existing.amount=(item->>'amount')::numeric)
    AND (existing.currency IS NULL OR existing.currency=item->>'currency')
    AND (existing.transaction_ts IS NULL OR existing.transaction_ts=(item->>'occurredAt')::timestamptz)
    AND (existing.parent_transaction_id IS NULL OR existing.parent_transaction_id IS NOT DISTINCT FROM item->>'parentTransactionId')
    AND existing.raw_json->>'provider_transaction_id'=item->>'transactionId' THEN
    UPDATE public.payment_transactions SET event_type=item->>'kind',parent_transaction_id=item->>'parentTransactionId',amount=(item->>'amount')::numeric,
    currency=item->>'currency',transaction_ts=(item->>'occurredAt')::timestamptz,financial_fingerprint=item->>'fingerprint',evidence_id=evidence_uuid,qualification='processor_evidence' WHERE id=existing.id;
    updated_count:=updated_count+1;
   ELSIF existing.financial_fingerprint IS DISTINCT FROM item->>'fingerprint' THEN RAISE EXCEPTION 'payment_financial_fact_conflict' USING ERRCODE='23514'; END IF;
  END IF;
 END LOOP;
 -- This path records processor evidence only. No conversions/sales or rollup writes.
 IF p_verification IS NOT NULL THEN
  IF jsonb_typeof(p_verification->'supported') IS DISTINCT FROM 'array' OR jsonb_typeof(p_verification->'unavailable') IS DISTINCT FROM 'array'
  OR NOT public.financial_reconciliation_metadata_is_safe(p_verification) THEN RAISE EXCEPTION 'payment_capabilities_invalid'; END IF;
  UPDATE public.commerce_provider_connections SET capabilities=p_verification,last_success_at=clock_timestamp(),last_error_code=NULL WHERE id=c.id AND organization_id=c.organization_id;
 END IF;
 UPDATE public.commerce_sync_runs SET status='completed',completed_at=clock_timestamp(),pages_completed=1,
 warnings_count=(SELECT count(*) FROM jsonb_array_elements(p_rows) v WHERE v->>'qualification'='review_required'),
 records_seen=jsonb_array_length(p_rows),records_created=inserted_count,records_updated=updated_count,records_unchanged=jsonb_array_length(p_rows)-inserted_count-updated_count WHERE id=p_run;
 UPDATE public.commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,last_completed_at=clock_timestamp(),last_error_code=NULL,payment_attempts=0,
 successful_through_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN greatest(successful_through_at,(p_expected->>'to')::timestamptz) ELSE successful_through_at END,
 resume_cursor=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE p_next::text END,
 active_window_start_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_start_at END,
 active_window_end_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_end_at END,
 next_overlap_at=CASE WHEN p_next IS NOT NULL AND p_next<>'null'::jsonb OR (p_expected->>'to')::timestamptz<clock_timestamp()-interval '5 minutes' THEN clock_timestamp() ELSE clock_timestamp()+interval '5 minutes' END WHERE id=s.id;
 RETURN jsonb_build_object('inserted',inserted_count,'updated',updated_count,'unchanged',jsonb_array_length(p_rows)-inserted_count-updated_count,'salesRevenue',false);
END $$;

CREATE FUNCTION public.payment_retain_evidence(p_schedule uuid,p_owner text,p_run uuid,p_evidence jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE;
BEGIN
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR SHARE;
 IF NOT FOUND OR s.lease_owner IS DISTINCT FROM p_owner OR s.lease_expires_at<=clock_timestamp()
 OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id)
 OR NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE id=p_run AND organization_id=s.organization_id AND connection_id=s.connection_id AND provider_account_id=s.provider_account_id AND status='running' AND metadata->>'schedule_id'=s.id::text)
 OR coalesce(p_evidence->>'payloadHash','')!~'^[a-f0-9]{64}$'
 OR coalesce(p_evidence->>'byteSize','')!~'^[0-9]{1,7}$' OR (p_evidence->>'byteSize')::bigint>4000000
 OR coalesce(p_evidence->>'storageReference','')<>'commerce-evidence/'||s.organization_id::text||'/'||s.connection_id::text||'/'||s.provider_account_id::text||'/payment_page/'||(p_evidence->>'payloadHash')
 THEN RAISE EXCEPTION 'payment_evidence_scope_denied' USING ERRCODE='42501'; END IF;
 INSERT INTO public.commerce_evidence_records(organization_id,connection_id,provider_account_id,sync_run_id,source_object_type,source_object_id,payload_hash,
 storage_backend,storage_reference,content_type,byte_size,observed_at,normalizer_version,pii_classification,retention_policy)
 VALUES(s.organization_id,s.connection_id,s.provider_account_id,p_run,'payment_page',p_evidence->>'payloadHash',p_evidence->>'payloadHash','object_storage',
 p_evidence->>'storageReference','application/json',(p_evidence->>'byteSize')::bigint,clock_timestamp(),'payment-v1','restricted','commerce-provider-raw-v1') ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION public.payment_manage_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid,p_action text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; s public.commerce_sync_schedules%ROWTYPE;
BEGIN
 a:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM 1 FROM public.commerce_provider_connections c JOIN public.commerce_provider_accounts pa ON pa.connection_id=c.id AND pa.organization_id=c.organization_id
 WHERE c.id=p_connection AND c.organization_id=p_org AND c.account_id=a AND c.metadata->>'payment_onboarding_version'='1'
 AND pa.metadata->>'payment_context_id'=p_context FOR UPDATE OF c,pa;
 IF NOT FOUND OR coalesce(p_action,'') NOT IN('pause','resume','retry','disconnect') THEN RAISE EXCEPTION 'payment_management_denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE connection_id=p_connection AND organization_id=p_org AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_schedule_unavailable'; END IF;
 IF p_action IN('resume','retry') THEN
  PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
  IF NOT public.commerce_schedule_permitted(p_org,p_connection) OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE id=p_connection AND status='connected')
  THEN RAISE EXCEPTION 'payment_schedule_held' USING ERRCODE='42501'; END IF;
 END IF;
 IF p_action='retry' THEN
  IF s.lease_owner IS NOT NULL AND s.lease_expires_at>clock_timestamp() OR NOT s.enabled OR s.activation_state<>'enabled'
  THEN RAISE EXCEPTION 'payment_retry_held' USING ERRCODE='42501'; END IF;
  UPDATE public.commerce_sync_schedules SET payment_attempts=0,last_error_code=NULL,next_overlap_at=now() WHERE id=s.id;
 ELSIF p_action='pause' THEN
  UPDATE public.commerce_sync_schedules SET enabled=false,activation_state='disabled' WHERE id=s.id;
 ELSIF p_action='resume' THEN
  UPDATE public.commerce_sync_schedules SET enabled=true,activation_state='enabled',payment_attempts=0,next_overlap_at=now() WHERE id=s.id;
 ELSIF p_action='disconnect' THEN
  UPDATE public.commerce_sync_schedules SET enabled=false,activation_state='disabled' WHERE id=s.id;
  UPDATE public.commerce_provider_connections SET status='disabled' WHERE id=p_connection AND organization_id=p_org;
  UPDATE public.commerce_provider_accounts SET status='disabled' WHERE connection_id=p_connection AND organization_id=p_org;
  UPDATE public.commerce_provider_account_bindings SET state='disabled' WHERE connection_id=p_connection AND organization_id=p_org;
  UPDATE public.commerce_provider_credentials SET revoked_at=now() WHERE connection_id=p_connection AND organization_id=p_org AND revoked_at IS NULL;
 END IF;
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,a,p_org,'payment.connection_'||p_action,'commerce_provider_connection',p_connection::text,'success','connectors.manage',gen_random_uuid()::text,jsonb_build_object('business_context_id',p_context));
END $$;

CREATE FUNCTION public.payment_fail_page(p_schedule uuid,p_owner text,p_run uuid,p_code text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF coalesce(p_code,'')!~'^[a-z][a-z0-9_]{0,79}$' THEN RAISE EXCEPTION 'payment_error_invalid'; END IF;
 UPDATE public.commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,last_failed_at=now(),last_error_code=p_code,next_overlap_at=now()+interval '5 minutes'
 WHERE id=p_schedule AND resource='payment_transactions' AND lease_owner=p_owner;
 IF FOUND THEN UPDATE public.commerce_sync_runs SET status='failed',completed_at=now(),last_error_code=p_code
 WHERE id=p_run AND metadata->>'schedule_id'=p_schedule::text AND status='running'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.payment_require_actor(uuid,text,uuid,uuid,text,text),
 public.payment_onboard_connection(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb),
 public.payment_claim_schedule(uuid,text,timestamptz),public.payment_commit_page(uuid,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb),
 public.payment_retain_evidence(uuid,text,uuid,jsonb),public.payment_manage_connection(uuid,text,uuid,uuid,text,uuid,text),
 public.payment_fail_page(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_require_actor(uuid,text,uuid,uuid,text,text),
 public.payment_onboard_connection(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb),
 public.payment_claim_schedule(uuid,text,timestamptz),public.payment_commit_page(uuid,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb),
 public.payment_retain_evidence(uuid,text,uuid,jsonb),public.payment_manage_connection(uuid,text,uuid,uuid,text,uuid,text),
 public.payment_fail_page(uuid,text,uuid,text) TO service_role;

INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('20261222122632','shared_payment_provider_readiness',ARRAY[$accepted_source_20261222122632$-- Offline candidate. Additive opt-in: no existing connection, binding, credential,
-- scheduler control, financial row or legacy path is updated by this migration.
-- Reuses commerce control/evidence/schedules and payment_transactions.
ALTER TABLE public.payment_transactions
 ADD COLUMN IF NOT EXISTS organization_id uuid,
 ADD COLUMN IF NOT EXISTS connection_id uuid,
 ADD COLUMN IF NOT EXISTS provider_account_id uuid,
 ADD COLUMN IF NOT EXISTS business_context_id text,
 ADD COLUMN IF NOT EXISTS source_event_id text,
 ADD COLUMN IF NOT EXISTS financial_fingerprint text,
 ADD COLUMN IF NOT EXISTS evidence_id uuid,
 ADD COLUMN IF NOT EXISTS qualification text;
CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_scoped_event_uidx
 ON public.payment_transactions(organization_id,connection_id,provider_account_id,source_event_id)
 WHERE organization_id IS NOT NULL AND source_event_id IS NOT NULL;
ALTER TABLE public.commerce_sync_schedules ADD COLUMN IF NOT EXISTS payment_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.commerce_sync_schedules ADD COLUMN IF NOT EXISTS payment_initial_through timestamptz;
-- Preserve existing grants and unscoped legacy access, but never expose new scoped
-- processor evidence directly to browser roles. Server routes project permissions.
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_legacy_access_compatibility ON public.payment_transactions FOR ALL TO anon,authenticated
 USING(organization_id IS NULL) WITH CHECK(organization_id IS NULL);
CREATE POLICY payment_scoped_server_only ON public.payment_transactions AS RESTRICTIVE FOR ALL TO anon,authenticated
 USING(organization_id IS NULL) WITH CHECK(organization_id IS NULL);

-- Server-role only, SECURITY INVOKER: no new RLS bypass or browser write surface.
CREATE FUNCTION public.payment_require_actor(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_permission text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE m record; owner_account uuid;
BEGIN
 SELECT mm.*,r.role_key,r.permissions INTO m FROM public.tracekit_memberships mm
 JOIN public.tracekit_users u ON u.id=mm.user_id JOIN public.tracekit_roles r ON r.id=mm.role_id
 WHERE mm.id=p_membership AND mm.user_id=p_actor AND u.workos_user_id=p_identity
 AND u.status='active' AND mm.status='active' AND mm.effective_from<=now()
 AND (mm.effective_until IS NULL OR mm.effective_until>now()) FOR SHARE OF mm,u,r;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_authority_unavailable' USING ERRCODE='42501'; END IF;
 SELECT o.owning_account_id INTO owner_account FROM public.tracekit_organizations o
 JOIN public.tracekit_accounts a ON a.id=o.owning_account_id
 JOIN public.tracekit_business_contexts b ON b.organization_id=o.id AND b.account_id=o.owning_account_id
 WHERE o.id=p_org AND b.id=p_context AND o.status='active' AND a.status='active' AND b.status='active' FOR SHARE OF o,a,b;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_context_unavailable' USING ERRCODE='42501'; END IF;
 -- Normal client sessions must have an exact organization and context grant.
 IF m.organization_id IS DISTINCT FROM p_org OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_context_access
 WHERE membership_id=p_membership AND organization_id=p_org AND business_context_id=p_context AND status='active')
 THEN RAISE EXCEPTION 'payment_scope_denied' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_permission_overrides WHERE membership_id=p_membership
 AND capability=p_permission AND effect='deny' AND (organization_id IS NULL OR organization_id=p_org))
 OR NOT(p_permission=ANY(m.permissions) OR m.role_key IN('organization-owner','organization-admin')
 OR EXISTS(SELECT 1 FROM public.tracekit_permission_overrides WHERE membership_id=p_membership
 AND capability=p_permission AND effect='allow' AND (organization_id IS NULL OR organization_id=p_org)))
 THEN RAISE EXCEPTION 'payment_permission_denied' USING ERRCODE='42501'; END IF;
 RETURN owner_account;
END $$;

CREATE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities,now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation')) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;

-- A schedule is the existing durable checkpoint/lease. Only opt-in connections qualify.
CREATE FUNCTION public.payment_claim_schedule(p_schedule uuid,p_owner text,p_now timestamptz)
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
 'from',greatest((pa.metadata->>'payment_import_from')::timestamptz,coalesce(s.successful_through_at-interval '1 hour',(pa.metadata->>'payment_import_from')::timestamptz)),
 'to',least(p_now,greatest((pa.metadata->>'payment_import_from')::timestamptz,coalesce(s.successful_through_at-interval '1 hour',(pa.metadata->>'payment_import_from')::timestamptz))+interval '1 day'),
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

CREATE FUNCTION public.payment_commit_page(p_schedule uuid,p_owner text,p_run uuid,p_credential uuid,p_expected jsonb,p_next jsonb,p_evidence jsonb,p_rows jsonb,p_verification jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE; c public.commerce_provider_connections%ROWTYPE; pa public.commerce_provider_accounts%ROWTYPE;
 item jsonb; existing public.payment_transactions%ROWTYPE; evidence_uuid uuid; inserted_count integer:=0; updated_count integer:=0; context_id text;
BEGIN
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND OR s.lease_owner IS DISTINCT FROM p_owner OR s.lease_expires_at<=clock_timestamp()
 OR NOT s.enabled OR s.activation_state<>'enabled' OR s.resume_cursor::jsonb IS DISTINCT FROM p_expected
 OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id)
 THEN RAISE EXCEPTION 'payment_lease_or_checkpoint_conflict' USING ERRCODE='40001'; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=s.connection_id AND organization_id=s.organization_id AND account_id=s.account_id AND status='connected' AND metadata->>'payment_onboarding_version'='1' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_connection_unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=s.provider_account_id AND connection_id=c.id AND organization_id=c.organization_id AND status='active' FOR SHARE;
 context_id:=pa.metadata->>'payment_context_id';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_contexts WHERE id=context_id AND organization_id=c.organization_id AND account_id=c.account_id AND status='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE connection_id=c.id AND provider_account_id=pa.id AND organization_id=c.organization_id AND provider=c.provider AND external_account_id=pa.provider_account_external_id AND state='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE id=p_credential AND connection_id=c.id AND organization_id=c.organization_id AND credential_type='api_key' AND revoked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE id=p_run AND connection_id=c.id AND organization_id=c.organization_id AND provider_account_id=pa.id AND status='running' AND metadata->>'schedule_id'=s.id::text AND metadata->>'version_id'=p_credential::text)
 THEN RAISE EXCEPTION 'payment_binding_or_credential_changed' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows)>200 OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object'
 OR coalesce(p_evidence->>'payloadHash','')!~'^[a-f0-9]{64}$' OR coalesce(p_evidence->>'byteSize','')!~'^[0-9]{1,7}$' OR (p_evidence->>'byteSize')::bigint>4000000
 OR coalesce(p_evidence->>'storageReference','')<>'commerce-evidence/'||c.organization_id::text||'/'||c.id::text||'/'||pa.id::text||'/payment_page/'||(p_evidence->>'payloadHash')
 THEN RAISE EXCEPTION 'payment_page_invalid' USING ERRCODE='22023'; END IF;
 IF p_next IS NOT NULL AND p_next<>'null'::jsonb AND (jsonb_typeof(p_next) IS DISTINCT FROM 'object' OR NOT(p_next ?& ARRAY['from','to','page','after']) OR (p_next->>'from')::timestamptz<>(p_expected->>'from')::timestamptz
 OR (p_next->>'to')::timestamptz<>(p_expected->>'to')::timestamptz OR (p_next->>'page')::integer<>(p_expected->>'page')::integer+1)
 THEN RAISE EXCEPTION 'payment_cursor_invalid' USING ERRCODE='22023'; END IF;
 INSERT INTO public.commerce_evidence_records(organization_id,connection_id,provider_account_id,sync_run_id,source_object_type,source_object_id,payload_hash,
 storage_backend,storage_reference,content_type,byte_size,observed_at,normalizer_version,pii_classification,retention_policy)
 VALUES(c.organization_id,c.id,pa.id,p_run,'payment_page',p_evidence->>'payloadHash',p_evidence->>'payloadHash','object_storage',
 p_evidence->>'storageReference','application/json',(p_evidence->>'byteSize')::bigint,clock_timestamp(),'payment-v1','restricted','commerce-provider-raw-v1')
 ON CONFLICT DO NOTHING RETURNING id INTO evidence_uuid;
 IF evidence_uuid IS NULL THEN SELECT id INTO evidence_uuid FROM public.commerce_evidence_records WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_object_type='payment_page' AND payload_hash=p_evidence->>'payloadHash' AND deleted_at IS NULL; END IF;
 IF evidence_uuid IS NULL THEN RAISE EXCEPTION 'payment_evidence_unavailable'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF coalesce(item->>'salesRevenue','')<>'false' OR coalesce(item->>'kind','') NOT IN('payment','refund','processor_fee','chargeback','chargeback_reversal','unavailable')
  OR nullif(item->>'sourceEventId','') IS NULL OR nullif(item->>'transactionId','') IS NULL
  OR coalesce(item->>'fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(item->>'qualification','') NOT IN('processor_evidence','review_required')
  OR (item->>'amount' IS NOT NULL AND item->>'amount'!~'^-?[0-9]{1,20}(\.[0-9]{1,9})?$')
  OR (item->>'currency' IS NOT NULL AND item->>'currency'!~'^[A-Z]{3}$')
  OR (item->>'qualification'='processor_evidence' AND (item->>'amount' IS NULL OR item->>'currency' IS NULL OR item->>'occurredAt' IS NULL OR item->>'kind'='unavailable'))
  THEN RAISE EXCEPTION 'payment_observation_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.payment_transactions(workspace_id,platform,account_id,transaction_id,event_type,source_event_id,organization_id,connection_id,provider_account_id,business_context_id,
  parent_transaction_id,amount,currency,transaction_ts,raw_json,financial_fingerprint,evidence_id,qualification,match_status)
  VALUES(c.organization_id::text,c.provider,'payment:'||pa.id::text,item->>'sourceEventId',item->>'kind',item->>'sourceEventId',c.organization_id,c.id,pa.id,context_id,
  item->>'parentTransactionId',(item->>'amount')::numeric,item->>'currency',(item->>'occurredAt')::timestamptz,
  jsonb_build_object('provider_transaction_id',item->>'transactionId','salesRevenue',false),item->>'fingerprint',evidence_uuid,item->>'qualification','unmatched')
  ON CONFLICT(organization_id,connection_id,provider_account_id,source_event_id) WHERE organization_id IS NOT NULL AND source_event_id IS NOT NULL DO NOTHING;
  IF FOUND THEN inserted_count:=inserted_count+1; ELSE
   SELECT * INTO existing FROM public.payment_transactions WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_event_id=item->>'sourceEventId';
   IF existing.qualification='review_required' AND item->>'qualification'='processor_evidence'
    AND (existing.amount IS NULL OR existing.amount=(item->>'amount')::numeric)
    AND (existing.currency IS NULL OR existing.currency=item->>'currency')
    AND (existing.transaction_ts IS NULL OR existing.transaction_ts=(item->>'occurredAt')::timestamptz)
    AND (existing.parent_transaction_id IS NULL OR existing.parent_transaction_id IS NOT DISTINCT FROM item->>'parentTransactionId')
    AND existing.raw_json->>'provider_transaction_id'=item->>'transactionId' THEN
    UPDATE public.payment_transactions SET event_type=item->>'kind',parent_transaction_id=item->>'parentTransactionId',amount=(item->>'amount')::numeric,
    currency=item->>'currency',transaction_ts=(item->>'occurredAt')::timestamptz,financial_fingerprint=item->>'fingerprint',evidence_id=evidence_uuid,qualification='processor_evidence' WHERE id=existing.id;
    updated_count:=updated_count+1;
   ELSIF existing.financial_fingerprint IS DISTINCT FROM item->>'fingerprint' THEN RAISE EXCEPTION 'payment_financial_fact_conflict' USING ERRCODE='23514'; END IF;
  END IF;
 END LOOP;
 -- This path records processor evidence only. No conversions/sales or rollup writes.
 IF p_verification IS NOT NULL THEN
  IF jsonb_typeof(p_verification->'supported') IS DISTINCT FROM 'array' OR jsonb_typeof(p_verification->'unavailable') IS DISTINCT FROM 'array'
  OR NOT public.financial_reconciliation_metadata_is_safe(p_verification) THEN RAISE EXCEPTION 'payment_capabilities_invalid'; END IF;
  UPDATE public.commerce_provider_connections SET capabilities=p_verification,last_success_at=clock_timestamp(),last_error_code=NULL WHERE id=c.id AND organization_id=c.organization_id;
 END IF;
 UPDATE public.commerce_sync_runs SET status='completed',completed_at=clock_timestamp(),pages_completed=1,
 warnings_count=(SELECT count(*) FROM jsonb_array_elements(p_rows) v WHERE v->>'qualification'='review_required'),
 records_seen=jsonb_array_length(p_rows),records_created=inserted_count,records_updated=updated_count,records_unchanged=jsonb_array_length(p_rows)-inserted_count-updated_count WHERE id=p_run;
 UPDATE public.commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,last_completed_at=clock_timestamp(),last_error_code=NULL,payment_attempts=0,
 successful_through_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN greatest(successful_through_at,(p_expected->>'to')::timestamptz) ELSE successful_through_at END,
 resume_cursor=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE p_next::text END,
 active_window_start_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_start_at END,
 active_window_end_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_end_at END,
 next_overlap_at=CASE WHEN p_next IS NOT NULL AND p_next<>'null'::jsonb OR (p_expected->>'to')::timestamptz<clock_timestamp()-interval '5 minutes' THEN clock_timestamp() ELSE clock_timestamp()+interval '5 minutes' END WHERE id=s.id;
 RETURN jsonb_build_object('inserted',inserted_count,'updated',updated_count,'unchanged',jsonb_array_length(p_rows)-inserted_count-updated_count,'salesRevenue',false);
END $$;

CREATE FUNCTION public.payment_retain_evidence(p_schedule uuid,p_owner text,p_run uuid,p_evidence jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE;
BEGIN
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR SHARE;
 IF NOT FOUND OR s.lease_owner IS DISTINCT FROM p_owner OR s.lease_expires_at<=clock_timestamp()
 OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id)
 OR NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE id=p_run AND organization_id=s.organization_id AND connection_id=s.connection_id AND provider_account_id=s.provider_account_id AND status='running' AND metadata->>'schedule_id'=s.id::text)
 OR coalesce(p_evidence->>'payloadHash','')!~'^[a-f0-9]{64}$'
 OR coalesce(p_evidence->>'byteSize','')!~'^[0-9]{1,7}$' OR (p_evidence->>'byteSize')::bigint>4000000
 OR coalesce(p_evidence->>'storageReference','')<>'commerce-evidence/'||s.organization_id::text||'/'||s.connection_id::text||'/'||s.provider_account_id::text||'/payment_page/'||(p_evidence->>'payloadHash')
 THEN RAISE EXCEPTION 'payment_evidence_scope_denied' USING ERRCODE='42501'; END IF;
 INSERT INTO public.commerce_evidence_records(organization_id,connection_id,provider_account_id,sync_run_id,source_object_type,source_object_id,payload_hash,
 storage_backend,storage_reference,content_type,byte_size,observed_at,normalizer_version,pii_classification,retention_policy)
 VALUES(s.organization_id,s.connection_id,s.provider_account_id,p_run,'payment_page',p_evidence->>'payloadHash',p_evidence->>'payloadHash','object_storage',
 p_evidence->>'storageReference','application/json',(p_evidence->>'byteSize')::bigint,clock_timestamp(),'payment-v1','restricted','commerce-provider-raw-v1') ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION public.payment_manage_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid,p_action text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; s public.commerce_sync_schedules%ROWTYPE;
BEGIN
 a:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM 1 FROM public.commerce_provider_connections c JOIN public.commerce_provider_accounts pa ON pa.connection_id=c.id AND pa.organization_id=c.organization_id
 WHERE c.id=p_connection AND c.organization_id=p_org AND c.account_id=a AND c.metadata->>'payment_onboarding_version'='1'
 AND pa.metadata->>'payment_context_id'=p_context FOR UPDATE OF c,pa;
 IF NOT FOUND OR coalesce(p_action,'') NOT IN('pause','resume','retry','disconnect') THEN RAISE EXCEPTION 'payment_management_denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE connection_id=p_connection AND organization_id=p_org AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_schedule_unavailable'; END IF;
 IF p_action IN('resume','retry') THEN
  PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
  IF NOT public.commerce_schedule_permitted(p_org,p_connection) OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE id=p_connection AND status='connected')
  THEN RAISE EXCEPTION 'payment_schedule_held' USING ERRCODE='42501'; END IF;
 END IF;
 IF p_action='retry' THEN
  IF s.lease_owner IS NOT NULL AND s.lease_expires_at>clock_timestamp() OR NOT s.enabled OR s.activation_state<>'enabled'
  THEN RAISE EXCEPTION 'payment_retry_held' USING ERRCODE='42501'; END IF;
  UPDATE public.commerce_sync_schedules SET payment_attempts=0,last_error_code=NULL,next_overlap_at=now() WHERE id=s.id;
 ELSIF p_action='pause' THEN
  UPDATE public.commerce_sync_schedules SET enabled=false,activation_state='disabled' WHERE id=s.id;
 ELSIF p_action='resume' THEN
  UPDATE public.commerce_sync_schedules SET enabled=true,activation_state='enabled',payment_attempts=0,next_overlap_at=now() WHERE id=s.id;
 ELSIF p_action='disconnect' THEN
  UPDATE public.commerce_sync_schedules SET enabled=false,activation_state='disabled' WHERE id=s.id;
  UPDATE public.commerce_provider_connections SET status='disabled' WHERE id=p_connection AND organization_id=p_org;
  UPDATE public.commerce_provider_accounts SET status='disabled' WHERE connection_id=p_connection AND organization_id=p_org;
  UPDATE public.commerce_provider_account_bindings SET state='disabled' WHERE connection_id=p_connection AND organization_id=p_org;
  UPDATE public.commerce_provider_credentials SET revoked_at=now() WHERE connection_id=p_connection AND organization_id=p_org AND revoked_at IS NULL;
 END IF;
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,a,p_org,'payment.connection_'||p_action,'commerce_provider_connection',p_connection::text,'success','connectors.manage',gen_random_uuid()::text,jsonb_build_object('business_context_id',p_context));
END $$;

CREATE FUNCTION public.payment_fail_page(p_schedule uuid,p_owner text,p_run uuid,p_code text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF coalesce(p_code,'')!~'^[a-z][a-z0-9_]{0,79}$' THEN RAISE EXCEPTION 'payment_error_invalid'; END IF;
 UPDATE public.commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,last_failed_at=now(),last_error_code=p_code,next_overlap_at=now()+interval '5 minutes'
 WHERE id=p_schedule AND resource='payment_transactions' AND lease_owner=p_owner;
 IF FOUND THEN UPDATE public.commerce_sync_runs SET status='failed',completed_at=now(),last_error_code=p_code
 WHERE id=p_run AND metadata->>'schedule_id'=p_schedule::text AND status='running'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.payment_require_actor(uuid,text,uuid,uuid,text,text),
 public.payment_onboard_connection(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb),
 public.payment_claim_schedule(uuid,text,timestamptz),public.payment_commit_page(uuid,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb),
 public.payment_retain_evidence(uuid,text,uuid,jsonb),public.payment_manage_connection(uuid,text,uuid,uuid,text,uuid,text),
 public.payment_fail_page(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_require_actor(uuid,text,uuid,uuid,text,text),
 public.payment_onboard_connection(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb),
 public.payment_claim_schedule(uuid,text,timestamptz),public.payment_commit_page(uuid,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb),
 public.payment_retain_evidence(uuid,text,uuid,jsonb),public.payment_manage_connection(uuid,text,uuid,uuid,text,uuid,text),
 public.payment_fail_page(uuid,text,uuid,text) TO service_role;
$accepted_source_20261222122632$]);

-- Exact accepted source supabase/migrations/20261222144054_payment_canonical_evidence_links.sql SHA256 de95b516b22376c7afd303af09ca0dcadf1c69a41731dae32708222235818512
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

INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('20261222144054','payment_canonical_evidence_links',ARRAY[$accepted_source_20261222144054$-- Link qualified processor corroboration to the EXISTING canonical event.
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
$accepted_source_20261222144054$]);

-- Exact accepted source supabase/migrations/20261222154713_nmi_merchant_key_access_binding.sql SHA256 d0276c83e4ed8dad59df9ed2479d9629c7b74c5a47f33db6a059db846aa1c771
-- Additive optional NMI access assurance. Existing merchant identity bindings,
-- legacy credentials, source authority, controls and financial behavior stay intact.
-- No gateway ID is verified from a label, key possession or self-attestation.
-- Canonical financial publication stays unavailable for credential-scoped reads.
CREATE OR REPLACE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean; access_only boolean; claimed_identity text;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 access_only:=p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped';
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'ownership_state','') NOT IN('credential_scoped','merchant_verified')
   OR (NOT access_only AND (p_capabilities->>'identity_method' IS DISTINCT FROM 'provider_profile' OR p_external LIKE 'provisional:%'))
   THEN RAISE EXCEPTION 'nmi_identity_assurance_unavailable'; END IF;
  IF access_only AND (p_external!~'^provisional:nmi-key:[a-f0-9]{64}$' OR p_capabilities->>'identity_method' IS DISTINCT FROM 'merchant_query_access'
   OR coalesce(p_capabilities->>'merchant_confirmation','')<>'true' OR coalesce(p_capabilities->>'claimed_gateway_id','')!~'^[A-Za-z0-9_-]{1,100}$')
   THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 END IF;
 claimed_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:' ELSE '' END||coalesce(p_capabilities->>'claimed_gateway_id','');
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' AND NOT access_only THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id') THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||claimed_identity,0));
  -- A claim cannot adopt an existing verified merchant binding, including NH.
  IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=claimed_identity)
  THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa0 JOIN public.commerce_provider_connections c0 ON c0.id=pa0.connection_id AND c0.organization_id=pa0.organization_id
   WHERE c0.provider='nmi' AND c0.environment=CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END AND pa0.organization_id=p_org AND pa0.status='active' AND pa0.metadata->>'payment_claimed_external_id'=p_capabilities->>'claimed_gateway_id')
  THEN RAISE EXCEPTION 'payment_claimed_account_already_connected' USING ERRCODE='23505'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities,now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation','payment_ownership_state',coalesce(p_capabilities->>'ownership_state','merchant_verified'),
 'payment_claimed_external_id',CASE WHEN access_only THEN p_capabilities->>'claimed_gateway_id' ELSE NULL END,'payment_identity_method',p_capabilities->>'identity_method','payment_merchant_confirmation',access_only,
 'payment_confirmed_by',CASE WHEN access_only THEN p_actor::text ELSE NULL END)) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;

CREATE OR REPLACE FUNCTION public.payment_commit_page(p_schedule uuid,p_owner text,p_run uuid,p_credential uuid,p_expected jsonb,p_next jsonb,p_evidence jsonb,p_rows jsonb,p_verification jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE; c public.commerce_provider_connections%ROWTYPE; pa public.commerce_provider_accounts%ROWTYPE;
 item jsonb; existing public.payment_transactions%ROWTYPE; evidence_uuid uuid; inserted_count integer:=0; updated_count integer:=0; context_id text;
BEGIN
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND OR s.lease_owner IS DISTINCT FROM p_owner OR s.lease_expires_at<=clock_timestamp()
 OR NOT s.enabled OR s.activation_state<>'enabled' OR s.resume_cursor::jsonb IS DISTINCT FROM p_expected
 OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id)
 THEN RAISE EXCEPTION 'payment_lease_or_checkpoint_conflict' USING ERRCODE='40001'; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=s.connection_id AND organization_id=s.organization_id AND account_id=s.account_id AND status='connected' AND metadata->>'payment_onboarding_version'='1' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_connection_unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=s.provider_account_id AND connection_id=c.id AND organization_id=c.organization_id AND status='active' FOR SHARE;
 context_id:=pa.metadata->>'payment_context_id';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_contexts WHERE id=context_id AND organization_id=c.organization_id AND account_id=c.account_id AND status='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE connection_id=c.id AND provider_account_id=pa.id AND organization_id=c.organization_id AND provider=c.provider AND external_account_id=pa.provider_account_external_id AND state='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE id=p_credential AND connection_id=c.id AND organization_id=c.organization_id AND credential_type='api_key' AND revoked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE id=p_run AND connection_id=c.id AND organization_id=c.organization_id AND provider_account_id=pa.id AND status='running' AND metadata->>'schedule_id'=s.id::text AND metadata->>'version_id'=p_credential::text)
 THEN RAISE EXCEPTION 'payment_binding_or_credential_changed' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows)>200 OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object'
 OR coalesce(p_evidence->>'payloadHash','')!~'^[a-f0-9]{64}$' OR coalesce(p_evidence->>'byteSize','')!~'^[0-9]{1,7}$' OR (p_evidence->>'byteSize')::bigint>4000000
 OR coalesce(p_evidence->>'storageReference','')<>'commerce-evidence/'||c.organization_id::text||'/'||c.id::text||'/'||pa.id::text||'/payment_page/'||(p_evidence->>'payloadHash')
 THEN RAISE EXCEPTION 'payment_page_invalid' USING ERRCODE='22023'; END IF;
 IF p_next IS NOT NULL AND p_next<>'null'::jsonb AND (jsonb_typeof(p_next) IS DISTINCT FROM 'object' OR NOT(p_next ?& ARRAY['from','to','page','after']) OR (p_next->>'from')::timestamptz<>(p_expected->>'from')::timestamptz
 OR (p_next->>'to')::timestamptz<>(p_expected->>'to')::timestamptz OR (p_next->>'page')::integer<>(p_expected->>'page')::integer+1)
 THEN RAISE EXCEPTION 'payment_cursor_invalid' USING ERRCODE='22023'; END IF;
 INSERT INTO public.commerce_evidence_records(organization_id,connection_id,provider_account_id,sync_run_id,source_object_type,source_object_id,payload_hash,
 storage_backend,storage_reference,content_type,byte_size,observed_at,normalizer_version,pii_classification,retention_policy)
 VALUES(c.organization_id,c.id,pa.id,p_run,'payment_page',p_evidence->>'payloadHash',p_evidence->>'payloadHash','object_storage',
 p_evidence->>'storageReference','application/json',(p_evidence->>'byteSize')::bigint,clock_timestamp(),'payment-v1','restricted','commerce-provider-raw-v1')
 ON CONFLICT DO NOTHING RETURNING id INTO evidence_uuid;
 IF evidence_uuid IS NULL THEN SELECT id INTO evidence_uuid FROM public.commerce_evidence_records WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_object_type='payment_page' AND payload_hash=p_evidence->>'payloadHash' AND deleted_at IS NULL; END IF;
 IF evidence_uuid IS NULL THEN RAISE EXCEPTION 'payment_evidence_unavailable'; END IF;
 IF c.provider='nmi' AND pa.metadata->>'payment_ownership_state' IS DISTINCT FROM 'merchant_verified' THEN
  IF p_verification->>'observed_gateway_id' IS NOT NULL AND p_verification->>'observed_gateway_id' IS DISTINCT FROM pa.metadata->>'payment_claimed_external_id'
  THEN RAISE EXCEPTION 'nmi_merchant_identity_mismatch' USING ERRCODE='42501'; END IF;
  IF p_verification IS NOT NULL THEN p_verification:=p_verification||jsonb_build_object('ownership_state','credential_scoped'); END IF;
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF c.provider='nmi' AND pa.metadata->>'payment_ownership_state' IS DISTINCT FROM 'merchant_verified' THEN item:=jsonb_set(item,'{qualification}','"review_required"'::jsonb); END IF;
  IF coalesce(item->>'salesRevenue','')<>'false' OR coalesce(item->>'kind','') NOT IN('payment','refund','processor_fee','chargeback','chargeback_reversal','unavailable')
  OR nullif(item->>'sourceEventId','') IS NULL OR nullif(item->>'transactionId','') IS NULL
  OR coalesce(item->>'fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(item->>'qualification','') NOT IN('processor_evidence','review_required')
  OR (item->>'amount' IS NOT NULL AND item->>'amount'!~'^-?[0-9]{1,20}(\.[0-9]{1,9})?$')
  OR (item->>'currency' IS NOT NULL AND item->>'currency'!~'^[A-Z]{3}$')
  OR (item->>'qualification'='processor_evidence' AND (item->>'amount' IS NULL OR item->>'currency' IS NULL OR item->>'occurredAt' IS NULL OR item->>'kind'='unavailable'))
  THEN RAISE EXCEPTION 'payment_observation_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.payment_transactions(workspace_id,platform,account_id,transaction_id,event_type,source_event_id,organization_id,connection_id,provider_account_id,business_context_id,
  parent_transaction_id,amount,currency,transaction_ts,raw_json,financial_fingerprint,evidence_id,qualification,match_status)
  VALUES(c.organization_id::text,c.provider,'payment:'||pa.id::text,item->>'sourceEventId',item->>'kind',item->>'sourceEventId',c.organization_id,c.id,pa.id,context_id,
  item->>'parentTransactionId',(item->>'amount')::numeric,item->>'currency',(item->>'occurredAt')::timestamptz,
  jsonb_build_object('provider_transaction_id',item->>'transactionId','salesRevenue',false),item->>'fingerprint',evidence_uuid,item->>'qualification','unmatched')
  ON CONFLICT(organization_id,connection_id,provider_account_id,source_event_id) WHERE organization_id IS NOT NULL AND source_event_id IS NOT NULL DO NOTHING;
  IF FOUND THEN inserted_count:=inserted_count+1; ELSE
   SELECT * INTO existing FROM public.payment_transactions WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_event_id=item->>'sourceEventId';
   IF existing.qualification='review_required' AND item->>'qualification'='processor_evidence'
    AND (existing.amount IS NULL OR existing.amount=(item->>'amount')::numeric)
    AND (existing.currency IS NULL OR existing.currency=item->>'currency')
    AND (existing.transaction_ts IS NULL OR existing.transaction_ts=(item->>'occurredAt')::timestamptz)
    AND (existing.parent_transaction_id IS NULL OR existing.parent_transaction_id IS NOT DISTINCT FROM item->>'parentTransactionId')
    AND existing.raw_json->>'provider_transaction_id'=item->>'transactionId' THEN
    UPDATE public.payment_transactions SET event_type=item->>'kind',parent_transaction_id=item->>'parentTransactionId',amount=(item->>'amount')::numeric,
    currency=item->>'currency',transaction_ts=(item->>'occurredAt')::timestamptz,financial_fingerprint=item->>'fingerprint',evidence_id=evidence_uuid,qualification='processor_evidence' WHERE id=existing.id;
    updated_count:=updated_count+1;
   ELSIF existing.financial_fingerprint IS DISTINCT FROM item->>'fingerprint' THEN RAISE EXCEPTION 'payment_financial_fact_conflict' USING ERRCODE='23514'; END IF;
  END IF;
 END LOOP;
 -- This path records processor evidence only. No conversions/sales or rollup writes.
 IF p_verification IS NOT NULL THEN
  IF jsonb_typeof(p_verification->'supported') IS DISTINCT FROM 'array' OR jsonb_typeof(p_verification->'unavailable') IS DISTINCT FROM 'array'
  OR NOT public.financial_reconciliation_metadata_is_safe(p_verification) THEN RAISE EXCEPTION 'payment_capabilities_invalid'; END IF;
  UPDATE public.commerce_provider_connections SET capabilities=p_verification,last_success_at=clock_timestamp(),last_error_code=NULL WHERE id=c.id AND organization_id=c.organization_id;
 END IF;
 UPDATE public.commerce_sync_runs SET status='completed',completed_at=clock_timestamp(),pages_completed=1,
 warnings_count=(SELECT count(*) FROM jsonb_array_elements(p_rows) v WHERE v->>'qualification'='review_required'),
 records_seen=jsonb_array_length(p_rows),records_created=inserted_count,records_updated=updated_count,records_unchanged=jsonb_array_length(p_rows)-inserted_count-updated_count WHERE id=p_run;
 UPDATE public.commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,last_completed_at=clock_timestamp(),last_error_code=NULL,payment_attempts=0,
 successful_through_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN greatest(successful_through_at,(p_expected->>'to')::timestamptz) ELSE successful_through_at END,
 resume_cursor=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE p_next::text END,
 active_window_start_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_start_at END,
 active_window_end_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_end_at END,
 next_overlap_at=CASE WHEN p_next IS NOT NULL AND p_next<>'null'::jsonb OR (p_expected->>'to')::timestamptz<clock_timestamp()-interval '5 minutes' THEN clock_timestamp() ELSE clock_timestamp()+interval '5 minutes' END WHERE id=s.id;
 RETURN jsonb_build_object('inserted',inserted_count,'updated',updated_count,'unchanged',jsonb_array_length(p_rows)-inserted_count-updated_count,'salesRevenue',false);
END $$;

CREATE OR REPLACE FUNCTION public.payment_link_canonical_event(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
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
 AND (c.provider<>'nmi' OR pa.metadata->>'payment_ownership_state'='merchant_verified')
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

CREATE OR REPLACE FUNCTION public.payment_canonical_events(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid)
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
 AND EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa WHERE pa.id=t.provider_account_id AND pa.connection_id=t.connection_id AND pa.organization_id=t.organization_id AND pa.provider_account_external_id=e.processor_account_id AND (t.platform<>'nmi' OR pa.metadata->>'payment_ownership_state'='merchant_verified'))
 AND e.ledger_type=CASE t.event_type WHEN 'payment' THEN 'sale' WHEN 'refund' THEN 'refund' WHEN 'processor_fee' THEN 'processor_fee'
 WHEN 'chargeback' THEN 'chargeback' WHEN 'chargeback_reversal' THEN 'chargeback_reversal' END
 AND e.data_quality_state IN('observed','verified') AND e.reconciliation_state IN('observed','reconciled')
 ORDER BY t.created_at DESC LIMIT 100) v;
 RETURN result;
END $$;

-- Correct a pending portal claim without rotating credentials, rebinding a
-- merchant, resuming a schedule or granting financial publication authority.
CREATE FUNCTION public.payment_update_nmi_claim(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid,p_gateway text,p_confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; c public.commerce_provider_connections%ROWTYPE; pa public.commerce_provider_accounts%ROWTYPE; merchant_identity text;
BEGIN
 a:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 IF p_confirmed IS NOT TRUE OR coalesce(p_gateway,'')!~'^[A-Za-z0-9_-]{1,100}$' THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=p_connection AND organization_id=p_org AND account_id=a AND provider='nmi' AND status='connected' AND metadata->>'payment_onboarding_version'='1' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_scope_denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE organization_id=p_org AND connection_id=p_connection AND status='active' AND metadata->>'payment_context_id'=p_context AND metadata->>'payment_ownership_state'='credential_scoped' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_scope_denied' USING ERRCODE='42501'; END IF;
 IF pa.metadata->>'payment_claimed_external_id'=p_gateway THEN RETURN jsonb_build_object('reused',true,'ownershipState','credential_scoped'); END IF;
 merchant_identity:=CASE WHEN c.environment='sandbox' THEN 'sandbox:' ELSE '' END||p_gateway;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||merchant_identity,0));
 IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=merchant_identity)
 THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts p0 JOIN public.commerce_provider_connections c0 ON c0.id=p0.connection_id AND c0.organization_id=p0.organization_id
 WHERE c0.provider='nmi' AND c0.environment=c.environment AND p0.organization_id=p_org AND p0.status='active' AND p0.id<>pa.id AND p0.metadata->>'payment_claimed_external_id'=p_gateway)
 THEN RAISE EXCEPTION 'payment_claimed_account_already_connected'; END IF;
 UPDATE public.commerce_provider_accounts SET metadata=metadata||jsonb_build_object('payment_claimed_external_id',p_gateway,'payment_confirmed_by',p_actor::text,'payment_claim_confirmed_at',clock_timestamp()::text) WHERE id=pa.id;
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,a,p_org,'nmi.portal_claim_corrected','commerce_provider_account',pa.id::text,'success','connectors.manage',gen_random_uuid()::text,jsonb_build_object('business_context_id',p_context,'ownership_state','credential_scoped','financial_publication',false));
 RETURN jsonb_build_object('reused',false,'ownershipState','credential_scoped','financialPublication',false);
END $$;
REVOKE ALL ON FUNCTION public.payment_update_nmi_claim(uuid,text,uuid,uuid,text,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_update_nmi_claim(uuid,text,uuid,uuid,text,uuid,text,boolean) TO service_role;


INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('20261222154713','nmi_merchant_key_access_binding',ARRAY[$accepted_source_20261222154713$-- Additive optional NMI access assurance. Existing merchant identity bindings,
-- legacy credentials, source authority, controls and financial behavior stay intact.
-- No gateway ID is verified from a label, key possession or self-attestation.
-- Canonical financial publication stays unavailable for credential-scoped reads.
BEGIN;
CREATE OR REPLACE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean; access_only boolean; claimed_identity text;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 access_only:=p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped';
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'ownership_state','') NOT IN('credential_scoped','merchant_verified')
   OR (NOT access_only AND (p_capabilities->>'identity_method' IS DISTINCT FROM 'provider_profile' OR p_external LIKE 'provisional:%'))
   THEN RAISE EXCEPTION 'nmi_identity_assurance_unavailable'; END IF;
  IF access_only AND (p_external!~'^provisional:nmi-key:[a-f0-9]{64}$' OR p_capabilities->>'identity_method' IS DISTINCT FROM 'merchant_query_access'
   OR coalesce(p_capabilities->>'merchant_confirmation','')<>'true' OR coalesce(p_capabilities->>'claimed_gateway_id','')!~'^[A-Za-z0-9_-]{1,100}$')
   THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 END IF;
 claimed_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:' ELSE '' END||coalesce(p_capabilities->>'claimed_gateway_id','');
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' AND NOT access_only THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id') THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||claimed_identity,0));
  -- A claim cannot adopt an existing verified merchant binding, including NH.
  IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=claimed_identity)
  THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa0 JOIN public.commerce_provider_connections c0 ON c0.id=pa0.connection_id AND c0.organization_id=pa0.organization_id
   WHERE c0.provider='nmi' AND c0.environment=CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END AND pa0.organization_id=p_org AND pa0.status='active' AND pa0.metadata->>'payment_claimed_external_id'=p_capabilities->>'claimed_gateway_id')
  THEN RAISE EXCEPTION 'payment_claimed_account_already_connected' USING ERRCODE='23505'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities,now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation','payment_ownership_state',coalesce(p_capabilities->>'ownership_state','merchant_verified'),
 'payment_claimed_external_id',CASE WHEN access_only THEN p_capabilities->>'claimed_gateway_id' ELSE NULL END,'payment_identity_method',p_capabilities->>'identity_method','payment_merchant_confirmation',access_only,
 'payment_confirmed_by',CASE WHEN access_only THEN p_actor::text ELSE NULL END)) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;

CREATE OR REPLACE FUNCTION public.payment_commit_page(p_schedule uuid,p_owner text,p_run uuid,p_credential uuid,p_expected jsonb,p_next jsonb,p_evidence jsonb,p_rows jsonb,p_verification jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE s public.commerce_sync_schedules%ROWTYPE; c public.commerce_provider_connections%ROWTYPE; pa public.commerce_provider_accounts%ROWTYPE;
 item jsonb; existing public.payment_transactions%ROWTYPE; evidence_uuid uuid; inserted_count integer:=0; updated_count integer:=0; context_id text;
BEGIN
 SELECT * INTO s FROM public.commerce_sync_schedules WHERE id=p_schedule AND resource='payment_transactions' FOR UPDATE;
 IF NOT FOUND OR s.lease_owner IS DISTINCT FROM p_owner OR s.lease_expires_at<=clock_timestamp()
 OR NOT s.enabled OR s.activation_state<>'enabled' OR s.resume_cursor::jsonb IS DISTINCT FROM p_expected
 OR NOT public.commerce_schedule_permitted(s.organization_id,s.connection_id)
 THEN RAISE EXCEPTION 'payment_lease_or_checkpoint_conflict' USING ERRCODE='40001'; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=s.connection_id AND organization_id=s.organization_id AND account_id=s.account_id AND status='connected' AND metadata->>'payment_onboarding_version'='1' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_connection_unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=s.provider_account_id AND connection_id=c.id AND organization_id=c.organization_id AND status='active' FOR SHARE;
 context_id:=pa.metadata->>'payment_context_id';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tracekit_business_contexts WHERE id=context_id AND organization_id=c.organization_id AND account_id=c.account_id AND status='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE connection_id=c.id AND provider_account_id=pa.id AND organization_id=c.organization_id AND provider=c.provider AND external_account_id=pa.provider_account_external_id AND state='active')
 OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE id=p_credential AND connection_id=c.id AND organization_id=c.organization_id AND credential_type='api_key' AND revoked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE id=p_run AND connection_id=c.id AND organization_id=c.organization_id AND provider_account_id=pa.id AND status='running' AND metadata->>'schedule_id'=s.id::text AND metadata->>'version_id'=p_credential::text)
 THEN RAISE EXCEPTION 'payment_binding_or_credential_changed' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows)>200 OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object'
 OR coalesce(p_evidence->>'payloadHash','')!~'^[a-f0-9]{64}$' OR coalesce(p_evidence->>'byteSize','')!~'^[0-9]{1,7}$' OR (p_evidence->>'byteSize')::bigint>4000000
 OR coalesce(p_evidence->>'storageReference','')<>'commerce-evidence/'||c.organization_id::text||'/'||c.id::text||'/'||pa.id::text||'/payment_page/'||(p_evidence->>'payloadHash')
 THEN RAISE EXCEPTION 'payment_page_invalid' USING ERRCODE='22023'; END IF;
 IF p_next IS NOT NULL AND p_next<>'null'::jsonb AND (jsonb_typeof(p_next) IS DISTINCT FROM 'object' OR NOT(p_next ?& ARRAY['from','to','page','after']) OR (p_next->>'from')::timestamptz<>(p_expected->>'from')::timestamptz
 OR (p_next->>'to')::timestamptz<>(p_expected->>'to')::timestamptz OR (p_next->>'page')::integer<>(p_expected->>'page')::integer+1)
 THEN RAISE EXCEPTION 'payment_cursor_invalid' USING ERRCODE='22023'; END IF;
 INSERT INTO public.commerce_evidence_records(organization_id,connection_id,provider_account_id,sync_run_id,source_object_type,source_object_id,payload_hash,
 storage_backend,storage_reference,content_type,byte_size,observed_at,normalizer_version,pii_classification,retention_policy)
 VALUES(c.organization_id,c.id,pa.id,p_run,'payment_page',p_evidence->>'payloadHash',p_evidence->>'payloadHash','object_storage',
 p_evidence->>'storageReference','application/json',(p_evidence->>'byteSize')::bigint,clock_timestamp(),'payment-v1','restricted','commerce-provider-raw-v1')
 ON CONFLICT DO NOTHING RETURNING id INTO evidence_uuid;
 IF evidence_uuid IS NULL THEN SELECT id INTO evidence_uuid FROM public.commerce_evidence_records WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_object_type='payment_page' AND payload_hash=p_evidence->>'payloadHash' AND deleted_at IS NULL; END IF;
 IF evidence_uuid IS NULL THEN RAISE EXCEPTION 'payment_evidence_unavailable'; END IF;
 IF c.provider='nmi' AND pa.metadata->>'payment_ownership_state' IS DISTINCT FROM 'merchant_verified' THEN
  IF p_verification->>'observed_gateway_id' IS NOT NULL AND p_verification->>'observed_gateway_id' IS DISTINCT FROM pa.metadata->>'payment_claimed_external_id'
  THEN RAISE EXCEPTION 'nmi_merchant_identity_mismatch' USING ERRCODE='42501'; END IF;
  IF p_verification IS NOT NULL THEN p_verification:=p_verification||jsonb_build_object('ownership_state','credential_scoped'); END IF;
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF c.provider='nmi' AND pa.metadata->>'payment_ownership_state' IS DISTINCT FROM 'merchant_verified' THEN item:=jsonb_set(item,'{qualification}','"review_required"'::jsonb); END IF;
  IF coalesce(item->>'salesRevenue','')<>'false' OR coalesce(item->>'kind','') NOT IN('payment','refund','processor_fee','chargeback','chargeback_reversal','unavailable')
  OR nullif(item->>'sourceEventId','') IS NULL OR nullif(item->>'transactionId','') IS NULL
  OR coalesce(item->>'fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(item->>'qualification','') NOT IN('processor_evidence','review_required')
  OR (item->>'amount' IS NOT NULL AND item->>'amount'!~'^-?[0-9]{1,20}(\.[0-9]{1,9})?$')
  OR (item->>'currency' IS NOT NULL AND item->>'currency'!~'^[A-Z]{3}$')
  OR (item->>'qualification'='processor_evidence' AND (item->>'amount' IS NULL OR item->>'currency' IS NULL OR item->>'occurredAt' IS NULL OR item->>'kind'='unavailable'))
  THEN RAISE EXCEPTION 'payment_observation_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.payment_transactions(workspace_id,platform,account_id,transaction_id,event_type,source_event_id,organization_id,connection_id,provider_account_id,business_context_id,
  parent_transaction_id,amount,currency,transaction_ts,raw_json,financial_fingerprint,evidence_id,qualification,match_status)
  VALUES(c.organization_id::text,c.provider,'payment:'||pa.id::text,item->>'sourceEventId',item->>'kind',item->>'sourceEventId',c.organization_id,c.id,pa.id,context_id,
  item->>'parentTransactionId',(item->>'amount')::numeric,item->>'currency',(item->>'occurredAt')::timestamptz,
  jsonb_build_object('provider_transaction_id',item->>'transactionId','salesRevenue',false),item->>'fingerprint',evidence_uuid,item->>'qualification','unmatched')
  ON CONFLICT(organization_id,connection_id,provider_account_id,source_event_id) WHERE organization_id IS NOT NULL AND source_event_id IS NOT NULL DO NOTHING;
  IF FOUND THEN inserted_count:=inserted_count+1; ELSE
   SELECT * INTO existing FROM public.payment_transactions WHERE organization_id=c.organization_id AND connection_id=c.id AND provider_account_id=pa.id AND source_event_id=item->>'sourceEventId';
   IF existing.qualification='review_required' AND item->>'qualification'='processor_evidence'
    AND (existing.amount IS NULL OR existing.amount=(item->>'amount')::numeric)
    AND (existing.currency IS NULL OR existing.currency=item->>'currency')
    AND (existing.transaction_ts IS NULL OR existing.transaction_ts=(item->>'occurredAt')::timestamptz)
    AND (existing.parent_transaction_id IS NULL OR existing.parent_transaction_id IS NOT DISTINCT FROM item->>'parentTransactionId')
    AND existing.raw_json->>'provider_transaction_id'=item->>'transactionId' THEN
    UPDATE public.payment_transactions SET event_type=item->>'kind',parent_transaction_id=item->>'parentTransactionId',amount=(item->>'amount')::numeric,
    currency=item->>'currency',transaction_ts=(item->>'occurredAt')::timestamptz,financial_fingerprint=item->>'fingerprint',evidence_id=evidence_uuid,qualification='processor_evidence' WHERE id=existing.id;
    updated_count:=updated_count+1;
   ELSIF existing.financial_fingerprint IS DISTINCT FROM item->>'fingerprint' THEN RAISE EXCEPTION 'payment_financial_fact_conflict' USING ERRCODE='23514'; END IF;
  END IF;
 END LOOP;
 -- This path records processor evidence only. No conversions/sales or rollup writes.
 IF p_verification IS NOT NULL THEN
  IF jsonb_typeof(p_verification->'supported') IS DISTINCT FROM 'array' OR jsonb_typeof(p_verification->'unavailable') IS DISTINCT FROM 'array'
  OR NOT public.financial_reconciliation_metadata_is_safe(p_verification) THEN RAISE EXCEPTION 'payment_capabilities_invalid'; END IF;
  UPDATE public.commerce_provider_connections SET capabilities=p_verification,last_success_at=clock_timestamp(),last_error_code=NULL WHERE id=c.id AND organization_id=c.organization_id;
 END IF;
 UPDATE public.commerce_sync_runs SET status='completed',completed_at=clock_timestamp(),pages_completed=1,
 warnings_count=(SELECT count(*) FROM jsonb_array_elements(p_rows) v WHERE v->>'qualification'='review_required'),
 records_seen=jsonb_array_length(p_rows),records_created=inserted_count,records_updated=updated_count,records_unchanged=jsonb_array_length(p_rows)-inserted_count-updated_count WHERE id=p_run;
 UPDATE public.commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,last_completed_at=clock_timestamp(),last_error_code=NULL,payment_attempts=0,
 successful_through_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN greatest(successful_through_at,(p_expected->>'to')::timestamptz) ELSE successful_through_at END,
 resume_cursor=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE p_next::text END,
 active_window_start_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_start_at END,
 active_window_end_at=CASE WHEN p_next IS NULL OR p_next='null'::jsonb THEN NULL ELSE active_window_end_at END,
 next_overlap_at=CASE WHEN p_next IS NOT NULL AND p_next<>'null'::jsonb OR (p_expected->>'to')::timestamptz<clock_timestamp()-interval '5 minutes' THEN clock_timestamp() ELSE clock_timestamp()+interval '5 minutes' END WHERE id=s.id;
 RETURN jsonb_build_object('inserted',inserted_count,'updated',updated_count,'unchanged',jsonb_array_length(p_rows)-inserted_count-updated_count,'salesRevenue',false);
END $$;

CREATE OR REPLACE FUNCTION public.payment_link_canonical_event(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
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
 AND (c.provider<>'nmi' OR pa.metadata->>'payment_ownership_state'='merchant_verified')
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

CREATE OR REPLACE FUNCTION public.payment_canonical_events(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid)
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
 AND EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa WHERE pa.id=t.provider_account_id AND pa.connection_id=t.connection_id AND pa.organization_id=t.organization_id AND pa.provider_account_external_id=e.processor_account_id AND (t.platform<>'nmi' OR pa.metadata->>'payment_ownership_state'='merchant_verified'))
 AND e.ledger_type=CASE t.event_type WHEN 'payment' THEN 'sale' WHEN 'refund' THEN 'refund' WHEN 'processor_fee' THEN 'processor_fee'
 WHEN 'chargeback' THEN 'chargeback' WHEN 'chargeback_reversal' THEN 'chargeback_reversal' END
 AND e.data_quality_state IN('observed','verified') AND e.reconciliation_state IN('observed','reconciled')
 ORDER BY t.created_at DESC LIMIT 100) v;
 RETURN result;
END $$;

-- Correct a pending portal claim without rotating credentials, rebinding a
-- merchant, resuming a schedule or granting financial publication authority.
CREATE FUNCTION public.payment_update_nmi_claim(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,p_connection uuid,p_gateway text,p_confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; c public.commerce_provider_connections%ROWTYPE; pa public.commerce_provider_accounts%ROWTYPE; merchant_identity text;
BEGIN
 a:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 IF p_confirmed IS NOT TRUE OR coalesce(p_gateway,'')!~'^[A-Za-z0-9_-]{1,100}$' THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=p_connection AND organization_id=p_org AND account_id=a AND provider='nmi' AND status='connected' AND metadata->>'payment_onboarding_version'='1' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_scope_denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO pa FROM public.commerce_provider_accounts WHERE organization_id=p_org AND connection_id=p_connection AND status='active' AND metadata->>'payment_context_id'=p_context AND metadata->>'payment_ownership_state'='credential_scoped' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment_scope_denied' USING ERRCODE='42501'; END IF;
 IF pa.metadata->>'payment_claimed_external_id'=p_gateway THEN RETURN jsonb_build_object('reused',true,'ownershipState','credential_scoped'); END IF;
 merchant_identity:=CASE WHEN c.environment='sandbox' THEN 'sandbox:' ELSE '' END||p_gateway;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||merchant_identity,0));
 IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=merchant_identity)
 THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts p0 JOIN public.commerce_provider_connections c0 ON c0.id=p0.connection_id AND c0.organization_id=p0.organization_id
 WHERE c0.provider='nmi' AND c0.environment=c.environment AND p0.organization_id=p_org AND p0.status='active' AND p0.id<>pa.id AND p0.metadata->>'payment_claimed_external_id'=p_gateway)
 THEN RAISE EXCEPTION 'payment_claimed_account_already_connected'; END IF;
 UPDATE public.commerce_provider_accounts SET metadata=metadata||jsonb_build_object('payment_claimed_external_id',p_gateway,'payment_confirmed_by',p_actor::text,'payment_claim_confirmed_at',clock_timestamp()::text) WHERE id=pa.id;
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,a,p_org,'nmi.portal_claim_corrected','commerce_provider_account',pa.id::text,'success','connectors.manage',gen_random_uuid()::text,jsonb_build_object('business_context_id',p_context,'ownership_state','credential_scoped','financial_publication',false));
 RETURN jsonb_build_object('reused',false,'ownershipState','credential_scoped','financialPublication',false);
END $$;
REVOKE ALL ON FUNCTION public.payment_update_nmi_claim(uuid,text,uuid,uuid,text,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_update_nmi_claim(uuid,text,uuid,uuid,text,uuid,text,boolean) TO service_role;

COMMIT;
$accepted_source_20261222154713$]);

-- Exact accepted source supabase/migrations/20261222163418_nmi_accepted_credential_scoped_contract.sql SHA256 a5f6a826dd815b3323ba2f5720872d6302d2c1342c6a9a0464a9fd9ed22535c8
-- Accepted WS-022 contract 54c8910c766b4df2c45f2c269b9ff2548761be5c. Offline only.
CREATE OR REPLACE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean; access_only boolean; claimed_identity text;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 IF NOT(p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped') THEN
  PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 END IF;
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 access_only:=p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped';
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'ownership_state','') NOT IN('credential_scoped','merchant_verified')
   OR (NOT access_only AND (p_capabilities->>'identity_method' IS DISTINCT FROM 'provider_profile' OR p_external LIKE 'provisional:%'))
   THEN RAISE EXCEPTION 'nmi_identity_assurance_unavailable'; END IF;
  IF access_only AND (p_external!~'^provisional:nmi-access:[0-9a-f-]{36}$' OR coalesce(p_capabilities->>'credential_fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(p_capabilities->>'fingerprint_key_id','') IS DISTINCT FROM p_encrypted->>'keyId' OR p_capabilities->>'identity_method' IS DISTINCT FROM 'merchant_query_access'
   OR coalesce(p_capabilities->>'merchant_confirmation','')<>'true' OR coalesce(p_capabilities->>'claimed_gateway_id','')!~'^[A-Za-z0-9_-]{1,100}$')
   THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 END IF;
 claimed_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:' ELSE '' END||coalesce(p_capabilities->>'claimed_gateway_id','');
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-fingerprint-key-version',0));
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint' IS NOT NULL AND metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM p_capabilities->>'fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_fingerprint_key_migration_required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-key:'||(p_capabilities->>'credential_fingerprint'),0));
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint'=p_capabilities->>'credential_fingerprint' FOR UPDATE;
  IF FOUND THEN
   SELECT * INTO c FROM public.commerce_provider_connections WHERE id=pa.connection_id FOR UPDATE;
   IF pa.organization_id<>p_org OR c.account_id<>owner_account OR c.setup_request_id IS DISTINCT FROM p_request
    OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context OR c.status<>'connected' OR pa.status<>'active'
    OR pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id'
    OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from
    OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=c.id AND organization_id=p_org AND revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_duplicate_key_conflict' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
  END IF;
 END IF;
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' AND NOT access_only THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id') THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||claimed_identity,0));
  -- A claim cannot adopt an existing verified merchant binding, including NH.
  IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=claimed_identity)
  THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa0 JOIN public.commerce_provider_connections c0 ON c0.id=pa0.connection_id AND c0.organization_id=pa0.organization_id
   WHERE c0.provider='nmi' AND c0.environment=CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END AND pa0.organization_id=p_org AND pa0.status='active' AND pa0.metadata->>'payment_claimed_external_id'=p_capabilities->>'claimed_gateway_id')
  THEN RAISE EXCEPTION 'payment_claimed_account_already_connected' USING ERRCODE='23505'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities-'credential_fingerprint'-'fingerprint_key_id',now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation','payment_ownership_state',coalesce(p_capabilities->>'ownership_state','merchant_verified'),
 'payment_claimed_external_id',CASE WHEN access_only THEN p_capabilities->>'claimed_gateway_id' ELSE NULL END,'payment_identity_method',p_capabilities->>'identity_method','payment_merchant_confirmation',access_only,
 'payment_confirmed_by',CASE WHEN access_only THEN p_actor::text ELSE NULL END,
 'payment_merchant_identity',CASE WHEN access_only THEN 'unverified' ELSE 'verified' END,
 'payment_key_fingerprint',CASE WHEN access_only THEN p_capabilities->>'credential_fingerprint' ELSE NULL END,
 'payment_fingerprint_key_id',CASE WHEN access_only THEN p_capabilities->>'fingerprint_key_id' ELSE NULL END)) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;


CREATE OR REPLACE FUNCTION public.payment_onboard_nmi_access_v1(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF p_provider IS DISTINCT FROM 'nmi' OR p_capabilities->>'ownership_state' IS DISTINCT FROM 'credential_scoped'
 THEN RAISE EXCEPTION 'nmi_unverified_access_required' USING ERRCODE='42501'; END IF;
 RETURN public.payment_onboard_connection(p_actor,p_identity,p_membership,p_org,p_context,p_request,p_provider,p_environment,p_label,p_external,p_import_from,p_capabilities,p_encrypted);
END $$;
REVOKE ALL ON FUNCTION public.payment_onboard_nmi_access_v1(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_onboard_nmi_access_v1(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb) TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS nmi_access_key_fingerprint_unique ON public.commerce_provider_accounts((metadata->>'payment_key_fingerprint')) WHERE metadata->>'payment_key_fingerprint' IS NOT NULL;

-- No generic rotation or direct metadata update may carry merchant continuity
-- into this access binding. Revoke/disconnect and onboard a new key/namespace.
CREATE OR REPLACE FUNCTION public.payment_guard_nmi_access_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='commerce_provider_accounts' THEN
  IF OLD.metadata->>'payment_ownership_state'='credential_scoped' AND (
   NEW.metadata->>'payment_ownership_state' IS DISTINCT FROM 'credential_scoped'
   OR NEW.provider_account_external_id IS DISTINCT FROM OLD.provider_account_external_id
   OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
   OR NEW.metadata->>'payment_merchant_identity' IS DISTINCT FROM OLD.metadata->>'payment_merchant_identity'
   OR NEW.metadata->>'payment_context_id' IS DISTINCT FROM OLD.metadata->>'payment_context_id'
   OR NEW.metadata->>'payment_external_id' IS DISTINCT FROM OLD.metadata->>'payment_external_id'
   OR NEW.metadata->>'payment_key_fingerprint' IS DISTINCT FROM OLD.metadata->>'payment_key_fingerprint'
   OR NEW.metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM OLD.metadata->>'payment_fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='commerce_provider_connections' THEN
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE connection_id=OLD.id AND metadata->>'payment_ownership_state'='credential_scoped')
   AND (NEW.provider IS DISTINCT FROM OLD.provider OR NEW.environment IS DISTINCT FROM OLD.environment
    OR NEW.external_account_id IS DISTINCT FROM OLD.external_account_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.setup_request_id IS DISTINCT FROM OLD.setup_request_id)
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE (connection_id=NEW.connection_id OR (TG_OP='UPDATE' AND connection_id=OLD.connection_id)) AND metadata->>'payment_ownership_state'='credential_scoped') THEN
   IF TG_OP='INSERT' THEN
    IF EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=NEW.connection_id)
    THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
   ELSIF NEW.secret_ciphertext IS DISTINCT FROM OLD.secret_ciphertext OR NEW.secret_iv IS DISTINCT FROM OLD.secret_iv
    OR NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id OR NEW.encryption_version IS DISTINCT FROM OLD.encryption_version
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
    OR NEW.credential_type IS DISTINCT FROM OLD.credential_type OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nmi_access_account_immutable BEFORE UPDATE ON public.commerce_provider_accounts FOR EACH ROW EXECUTE FUNCTION public.payment_guard_nmi_access_binding();
CREATE TRIGGER nmi_access_connection_immutable BEFORE UPDATE ON public.commerce_provider_connections FOR EACH ROW EXECUTE FUNCTION public.payment_guard_nmi_access_binding();
CREATE TRIGGER nmi_access_credential_immutable BEFORE INSERT OR UPDATE ON public.commerce_provider_credentials FOR EACH ROW EXECUTE FUNCTION public.payment_guard_nmi_access_binding();
REVOKE ALL ON FUNCTION public.payment_guard_nmi_access_binding() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_guard_nmi_access_binding() TO service_role;


INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('20261222163418','nmi_accepted_credential_scoped_contract',ARRAY[$accepted_source_20261222163418$-- Accepted WS-022 contract 54c8910c766b4df2c45f2c269b9ff2548761be5c. Offline only.
BEGIN;
CREATE OR REPLACE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean; access_only boolean; claimed_identity text;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 IF NOT(p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped') THEN
  PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 END IF;
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 access_only:=p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped';
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'ownership_state','') NOT IN('credential_scoped','merchant_verified')
   OR (NOT access_only AND (p_capabilities->>'identity_method' IS DISTINCT FROM 'provider_profile' OR p_external LIKE 'provisional:%'))
   THEN RAISE EXCEPTION 'nmi_identity_assurance_unavailable'; END IF;
  IF access_only AND (p_external!~'^provisional:nmi-access:[0-9a-f-]{36}$' OR coalesce(p_capabilities->>'credential_fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(p_capabilities->>'fingerprint_key_id','') IS DISTINCT FROM p_encrypted->>'keyId' OR p_capabilities->>'identity_method' IS DISTINCT FROM 'merchant_query_access'
   OR coalesce(p_capabilities->>'merchant_confirmation','')<>'true' OR coalesce(p_capabilities->>'claimed_gateway_id','')!~'^[A-Za-z0-9_-]{1,100}$')
   THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 END IF;
 claimed_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:' ELSE '' END||coalesce(p_capabilities->>'claimed_gateway_id','');
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-fingerprint-key-version',0));
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint' IS NOT NULL AND metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM p_capabilities->>'fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_fingerprint_key_migration_required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-key:'||(p_capabilities->>'credential_fingerprint'),0));
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint'=p_capabilities->>'credential_fingerprint' FOR UPDATE;
  IF FOUND THEN
   SELECT * INTO c FROM public.commerce_provider_connections WHERE id=pa.connection_id FOR UPDATE;
   IF pa.organization_id<>p_org OR c.account_id<>owner_account OR c.setup_request_id IS DISTINCT FROM p_request
    OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context OR c.status<>'connected' OR pa.status<>'active'
    OR pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id'
    OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from
    OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=c.id AND organization_id=p_org AND revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_duplicate_key_conflict' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
  END IF;
 END IF;
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' AND NOT access_only THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id') THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||claimed_identity,0));
  -- A claim cannot adopt an existing verified merchant binding, including NH.
  IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=claimed_identity)
  THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa0 JOIN public.commerce_provider_connections c0 ON c0.id=pa0.connection_id AND c0.organization_id=pa0.organization_id
   WHERE c0.provider='nmi' AND c0.environment=CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END AND pa0.organization_id=p_org AND pa0.status='active' AND pa0.metadata->>'payment_claimed_external_id'=p_capabilities->>'claimed_gateway_id')
  THEN RAISE EXCEPTION 'payment_claimed_account_already_connected' USING ERRCODE='23505'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities-'credential_fingerprint'-'fingerprint_key_id',now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation','payment_ownership_state',coalesce(p_capabilities->>'ownership_state','merchant_verified'),
 'payment_claimed_external_id',CASE WHEN access_only THEN p_capabilities->>'claimed_gateway_id' ELSE NULL END,'payment_identity_method',p_capabilities->>'identity_method','payment_merchant_confirmation',access_only,
 'payment_confirmed_by',CASE WHEN access_only THEN p_actor::text ELSE NULL END,
 'payment_merchant_identity',CASE WHEN access_only THEN 'unverified' ELSE 'verified' END,
 'payment_key_fingerprint',CASE WHEN access_only THEN p_capabilities->>'credential_fingerprint' ELSE NULL END,
 'payment_fingerprint_key_id',CASE WHEN access_only THEN p_capabilities->>'fingerprint_key_id' ELSE NULL END)) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;


CREATE OR REPLACE FUNCTION public.payment_onboard_nmi_access_v1(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF p_provider IS DISTINCT FROM 'nmi' OR p_capabilities->>'ownership_state' IS DISTINCT FROM 'credential_scoped'
 THEN RAISE EXCEPTION 'nmi_unverified_access_required' USING ERRCODE='42501'; END IF;
 RETURN public.payment_onboard_connection(p_actor,p_identity,p_membership,p_org,p_context,p_request,p_provider,p_environment,p_label,p_external,p_import_from,p_capabilities,p_encrypted);
END $$;
REVOKE ALL ON FUNCTION public.payment_onboard_nmi_access_v1(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_onboard_nmi_access_v1(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb) TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS nmi_access_key_fingerprint_unique ON public.commerce_provider_accounts((metadata->>'payment_key_fingerprint')) WHERE metadata->>'payment_key_fingerprint' IS NOT NULL;

-- No generic rotation or direct metadata update may carry merchant continuity
-- into this access binding. Revoke/disconnect and onboard a new key/namespace.
CREATE OR REPLACE FUNCTION public.payment_guard_nmi_access_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='commerce_provider_accounts' THEN
  IF OLD.metadata->>'payment_ownership_state'='credential_scoped' AND (
   NEW.metadata->>'payment_ownership_state' IS DISTINCT FROM 'credential_scoped'
   OR NEW.provider_account_external_id IS DISTINCT FROM OLD.provider_account_external_id
   OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
   OR NEW.metadata->>'payment_merchant_identity' IS DISTINCT FROM OLD.metadata->>'payment_merchant_identity'
   OR NEW.metadata->>'payment_context_id' IS DISTINCT FROM OLD.metadata->>'payment_context_id'
   OR NEW.metadata->>'payment_external_id' IS DISTINCT FROM OLD.metadata->>'payment_external_id'
   OR NEW.metadata->>'payment_key_fingerprint' IS DISTINCT FROM OLD.metadata->>'payment_key_fingerprint'
   OR NEW.metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM OLD.metadata->>'payment_fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='commerce_provider_connections' THEN
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE connection_id=OLD.id AND metadata->>'payment_ownership_state'='credential_scoped')
   AND (NEW.provider IS DISTINCT FROM OLD.provider OR NEW.environment IS DISTINCT FROM OLD.environment
    OR NEW.external_account_id IS DISTINCT FROM OLD.external_account_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.setup_request_id IS DISTINCT FROM OLD.setup_request_id)
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE (connection_id=NEW.connection_id OR (TG_OP='UPDATE' AND connection_id=OLD.connection_id)) AND metadata->>'payment_ownership_state'='credential_scoped') THEN
   IF TG_OP='INSERT' THEN
    IF EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=NEW.connection_id)
    THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
   ELSIF NEW.secret_ciphertext IS DISTINCT FROM OLD.secret_ciphertext OR NEW.secret_iv IS DISTINCT FROM OLD.secret_iv
    OR NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id OR NEW.encryption_version IS DISTINCT FROM OLD.encryption_version
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
    OR NEW.credential_type IS DISTINCT FROM OLD.credential_type OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nmi_access_account_immutable BEFORE UPDATE ON public.commerce_provider_accounts FOR EACH ROW EXECUTE FUNCTION public.payment_guard_nmi_access_binding();
CREATE TRIGGER nmi_access_connection_immutable BEFORE UPDATE ON public.commerce_provider_connections FOR EACH ROW EXECUTE FUNCTION public.payment_guard_nmi_access_binding();
CREATE TRIGGER nmi_access_credential_immutable BEFORE INSERT OR UPDATE ON public.commerce_provider_credentials FOR EACH ROW EXECUTE FUNCTION public.payment_guard_nmi_access_binding();
REVOKE ALL ON FUNCTION public.payment_guard_nmi_access_binding() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.payment_guard_nmi_access_binding() TO service_role;

COMMIT;
$accepted_source_20261222163418$]);

-- Exact accepted source supabase/migrations/20261222170849_nmi_cross_assurance_key_guard.sql SHA256 0253116d80ed19f7b362619c94231603fc2c6d79e0b671b2de08e5a92e40bc15
-- NMI-K01: extend the accepted keyed duplicate guard across new NMI assurance modes.
-- No legacy credential fingerprinting, assurance promotion or ownership reassignment.
CREATE OR REPLACE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean; access_only boolean; claimed_identity text;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 IF NOT(p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped') THEN
  PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 END IF;
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 access_only:=p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped';
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'ownership_state','') NOT IN('credential_scoped','merchant_verified')
   OR (NOT access_only AND (p_capabilities->>'identity_method' IS DISTINCT FROM 'provider_profile' OR p_external LIKE 'provisional:%'))
   THEN RAISE EXCEPTION 'nmi_identity_assurance_unavailable'; END IF;
  IF access_only AND (p_external!~'^provisional:nmi-access:[0-9a-f-]{36}$' OR coalesce(p_capabilities->>'credential_fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(p_capabilities->>'fingerprint_key_id','') IS DISTINCT FROM p_encrypted->>'keyId' OR p_capabilities->>'identity_method' IS DISTINCT FROM 'merchant_query_access'
   OR coalesce(p_capabilities->>'merchant_confirmation','')<>'true' OR coalesce(p_capabilities->>'claimed_gateway_id','')!~'^[A-Za-z0-9_-]{1,100}$')
   THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 END IF;
 claimed_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:' ELSE '' END||coalesce(p_capabilities->>'claimed_gateway_id','');
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'credential_fingerprint','')!~'^[a-f0-9]{64}$' OR nullif(p_capabilities->>'fingerprint_key_id','') IS NULL OR p_capabilities->>'fingerprint_key_id' IS DISTINCT FROM p_encrypted->>'keyId'
  THEN RAISE EXCEPTION 'nmi_key_fingerprint_required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-fingerprint-key-version',0));
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint' IS NOT NULL AND metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM p_capabilities->>'fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_fingerprint_key_migration_required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-key:'||(p_capabilities->>'credential_fingerprint'),0));
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint'=p_capabilities->>'credential_fingerprint' FOR UPDATE;
  IF FOUND THEN
   SELECT * INTO c FROM public.commerce_provider_connections WHERE id=pa.connection_id FOR UPDATE;
   IF pa.metadata->>'payment_ownership_state' IS DISTINCT FROM p_capabilities->>'ownership_state'
    OR (NOT access_only AND pa.metadata->>'payment_external_id' IS DISTINCT FROM p_external)
    OR pa.organization_id<>p_org OR c.account_id<>owner_account OR (access_only AND c.setup_request_id IS DISTINCT FROM p_request)
    OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context OR c.status<>'connected' OR pa.status<>'active'
    OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id')
    OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from
    OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=c.id AND organization_id=p_org AND revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_duplicate_key_conflict' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
  END IF;
 END IF;
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' AND NOT access_only THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id') THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF p_provider='nmi' AND pa.metadata->>'payment_key_fingerprint' IS DISTINCT FROM p_capabilities->>'credential_fingerprint' THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||claimed_identity,0));
  -- A claim cannot adopt an existing verified merchant binding, including NH.
  IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=claimed_identity)
  THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa0 JOIN public.commerce_provider_connections c0 ON c0.id=pa0.connection_id AND c0.organization_id=pa0.organization_id
   WHERE c0.provider='nmi' AND c0.environment=CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END AND pa0.organization_id=p_org AND pa0.status='active' AND pa0.metadata->>'payment_claimed_external_id'=p_capabilities->>'claimed_gateway_id')
  THEN RAISE EXCEPTION 'payment_claimed_account_already_connected' USING ERRCODE='23505'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities-'credential_fingerprint'-'fingerprint_key_id',now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation','payment_ownership_state',coalesce(p_capabilities->>'ownership_state','merchant_verified'),
 'payment_claimed_external_id',CASE WHEN access_only THEN p_capabilities->>'claimed_gateway_id' ELSE NULL END,'payment_identity_method',p_capabilities->>'identity_method','payment_merchant_confirmation',access_only,
 'payment_confirmed_by',CASE WHEN access_only THEN p_actor::text ELSE NULL END,
 'payment_merchant_identity',CASE WHEN access_only THEN 'unverified' ELSE 'verified' END,
 'payment_key_fingerprint',CASE WHEN p_provider='nmi' THEN p_capabilities->>'credential_fingerprint' ELSE NULL END,
 'payment_fingerprint_key_id',CASE WHEN p_provider='nmi' THEN p_capabilities->>'fingerprint_key_id' ELSE NULL END)) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;



CREATE OR REPLACE FUNCTION public.payment_guard_nmi_access_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='commerce_provider_accounts' THEN
  IF (OLD.metadata->>'payment_ownership_state'='credential_scoped' OR OLD.metadata->>'payment_key_fingerprint' IS NOT NULL) AND (
   NEW.metadata->>'payment_ownership_state' IS DISTINCT FROM OLD.metadata->>'payment_ownership_state'
   OR NEW.provider_account_external_id IS DISTINCT FROM OLD.provider_account_external_id
   OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
   OR NEW.metadata->>'payment_merchant_identity' IS DISTINCT FROM OLD.metadata->>'payment_merchant_identity'
   OR NEW.metadata->>'payment_context_id' IS DISTINCT FROM OLD.metadata->>'payment_context_id'
   OR NEW.metadata->>'payment_external_id' IS DISTINCT FROM OLD.metadata->>'payment_external_id'
   OR NEW.metadata->>'payment_key_fingerprint' IS DISTINCT FROM OLD.metadata->>'payment_key_fingerprint'
   OR NEW.metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM OLD.metadata->>'payment_fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='commerce_provider_connections' THEN
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE connection_id=OLD.id AND (metadata->>'payment_ownership_state'='credential_scoped' OR metadata->>'payment_key_fingerprint' IS NOT NULL))
   AND (NEW.provider IS DISTINCT FROM OLD.provider OR NEW.environment IS DISTINCT FROM OLD.environment
    OR NEW.external_account_id IS DISTINCT FROM OLD.external_account_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.setup_request_id IS DISTINCT FROM OLD.setup_request_id)
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE (connection_id=NEW.connection_id OR (TG_OP='UPDATE' AND connection_id=OLD.connection_id)) AND (metadata->>'payment_ownership_state'='credential_scoped' OR metadata->>'payment_key_fingerprint' IS NOT NULL)) THEN
   IF TG_OP='INSERT' THEN
    IF EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=NEW.connection_id)
    THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
   ELSIF NEW.secret_ciphertext IS DISTINCT FROM OLD.secret_ciphertext OR NEW.secret_iv IS DISTINCT FROM OLD.secret_iv
    OR NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id OR NEW.encryption_version IS DISTINCT FROM OLD.encryption_version
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
    OR NEW.credential_type IS DISTINCT FROM OLD.credential_type OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;


INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('20261222170849','nmi_cross_assurance_key_guard',ARRAY[$accepted_source_20261222170849$-- NMI-K01: extend the accepted keyed duplicate guard across new NMI assurance modes.
-- No legacy credential fingerprinting, assurance promotion or ownership reassignment.
BEGIN;
CREATE OR REPLACE FUNCTION public.payment_onboard_connection(p_actor uuid,p_identity text,p_membership uuid,p_org uuid,p_context text,
 p_request uuid,p_provider text,p_environment text,p_label text,p_external text,p_import_from timestamptz,p_capabilities jsonb,p_encrypted jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_account uuid; c public.commerce_provider_connections%ROWTYPE;
 pa public.commerce_provider_accounts%ROWTYPE; b public.commerce_provider_account_bindings%ROWTYPE;
 external_identity text; permitted boolean; access_only boolean; claimed_identity text;
BEGIN
 owner_account:=public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'connectors.manage');
 PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'imports.manage');
 IF NOT(p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped') THEN
  PERFORM public.payment_require_actor(p_actor,p_identity,p_membership,p_org,p_context,'financials.reconcile');
 END IF;
 IF coalesce(p_provider,'') NOT IN('paypal','nmi','stripe') OR coalesce(p_environment,'') NOT IN('live','sandbox') OR p_request IS NULL
 OR nullif(btrim(p_label),'') IS NULL OR length(p_label)>120 OR nullif(btrim(p_external),'') IS NULL
 OR length(p_external)>200 OR p_import_from IS NULL OR p_import_from>now() OR p_import_from<'2000-01-01'
 OR jsonb_typeof(p_capabilities) IS DISTINCT FROM 'object' OR jsonb_typeof(p_encrypted) IS DISTINCT FROM 'object'
 OR coalesce(p_encrypted->>'version','')<>'1'
 OR nullif(p_encrypted->>'keyId','') IS NULL OR coalesce(p_encrypted->>'iv','')!~'^\\x[0-9a-f]{24}$'
 OR coalesce(p_encrypted->>'ciphertext','')!~'^\\x[0-9a-f]{34,}$'
 THEN RAISE EXCEPTION 'payment_setup_invalid' USING ERRCODE='22023'; END IF;
 access_only:=p_provider='nmi' AND p_capabilities->>'ownership_state'='credential_scoped';
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'ownership_state','') NOT IN('credential_scoped','merchant_verified')
   OR (NOT access_only AND (p_capabilities->>'identity_method' IS DISTINCT FROM 'provider_profile' OR p_external LIKE 'provisional:%'))
   THEN RAISE EXCEPTION 'nmi_identity_assurance_unavailable'; END IF;
  IF access_only AND (p_external!~'^provisional:nmi-access:[0-9a-f-]{36}$' OR coalesce(p_capabilities->>'credential_fingerprint','')!~'^[a-f0-9]{64}$' OR coalesce(p_capabilities->>'fingerprint_key_id','') IS DISTINCT FROM p_encrypted->>'keyId' OR p_capabilities->>'identity_method' IS DISTINCT FROM 'merchant_query_access'
   OR coalesce(p_capabilities->>'merchant_confirmation','')<>'true' OR coalesce(p_capabilities->>'claimed_gateway_id','')!~'^[A-Za-z0-9_-]{1,100}$')
   THEN RAISE EXCEPTION 'nmi_merchant_confirmation_required'; END IF;
 END IF;
 claimed_identity:=CASE WHEN p_environment='sandbox' THEN 'sandbox:' ELSE '' END||coalesce(p_capabilities->>'claimed_gateway_id','');
 IF p_provider='nmi' THEN
  IF coalesce(p_capabilities->>'credential_fingerprint','')!~'^[a-f0-9]{64}$' OR nullif(p_capabilities->>'fingerprint_key_id','') IS NULL OR p_capabilities->>'fingerprint_key_id' IS DISTINCT FROM p_encrypted->>'keyId'
  THEN RAISE EXCEPTION 'nmi_key_fingerprint_required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-fingerprint-key-version',0));
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint' IS NOT NULL AND metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM p_capabilities->>'fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_fingerprint_key_migration_required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('nmi-key:'||(p_capabilities->>'credential_fingerprint'),0));
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE metadata->>'payment_key_fingerprint'=p_capabilities->>'credential_fingerprint' FOR UPDATE;
  IF FOUND THEN
   SELECT * INTO c FROM public.commerce_provider_connections WHERE id=pa.connection_id FOR UPDATE;
   IF pa.metadata->>'payment_ownership_state' IS DISTINCT FROM p_capabilities->>'ownership_state'
    OR (NOT access_only AND pa.metadata->>'payment_external_id' IS DISTINCT FROM p_external)
    OR pa.organization_id<>p_org OR c.account_id<>owner_account OR (access_only AND c.setup_request_id IS DISTINCT FROM p_request)
    OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context OR c.status<>'connected' OR pa.status<>'active'
    OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id')
    OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from
    OR NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=c.id AND organization_id=p_org AND revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_duplicate_key_conflict' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
  END IF;
 END IF;
 -- Binding identity is provider+environment scoped; preserve existing live IDs.
 external_identity:=CASE WHEN p_environment='sandbox' AND NOT access_only THEN 'sandbox:'||p_external ELSE p_external END;
 PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:'||p_provider||':'||external_identity,0));
 SELECT * INTO b FROM public.commerce_provider_account_bindings WHERE provider=p_provider AND external_account_id=external_identity FOR UPDATE;
 IF FOUND THEN
  IF b.organization_id<>p_org OR b.account_id<>owner_account OR b.state<>'active' THEN
   RAISE EXCEPTION 'payment_ownership_conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.commerce_provider_connections WHERE id=b.connection_id AND organization_id=p_org FOR UPDATE;
  SELECT * INTO pa FROM public.commerce_provider_accounts WHERE id=b.provider_account_id AND connection_id=c.id AND organization_id=p_org FOR UPDATE;
  -- Never adopt, rotate, rebind or resume an existing legacy/disabled account implicitly.
  IF c.metadata->>'payment_onboarding_version' IS DISTINCT FROM '1' OR pa.metadata->>'payment_context_id' IS DISTINCT FROM p_context
   OR (pa.metadata->>'payment_import_from')::timestamptz IS DISTINCT FROM p_import_from OR c.status<>'connected'
   OR pa.status<>'active' OR (access_only AND pa.metadata->>'payment_claimed_external_id' IS DISTINCT FROM p_capabilities->>'claimed_gateway_id') THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF p_provider='nmi' AND pa.metadata->>'payment_key_fingerprint' IS DISTINCT FROM p_capabilities->>'credential_fingerprint' THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',true);
 END IF;
 IF access_only THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('payment-owner:nmi:'||claimed_identity,0));
  -- A claim cannot adopt an existing verified merchant binding, including NH.
  IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id=claimed_identity)
  THEN RAISE EXCEPTION 'payment_existing_account_held' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts pa0 JOIN public.commerce_provider_connections c0 ON c0.id=pa0.connection_id AND c0.organization_id=pa0.organization_id
   WHERE c0.provider='nmi' AND c0.environment=CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END AND pa0.organization_id=p_org AND pa0.status='active' AND pa0.metadata->>'payment_claimed_external_id'=p_capabilities->>'claimed_gateway_id')
  THEN RAISE EXCEPTION 'payment_claimed_account_already_connected' USING ERRCODE='23505'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_connections WHERE organization_id=p_org AND setup_request_id=p_request)
 THEN RAISE EXCEPTION 'payment_setup_request_conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO public.commerce_provider_connections(account_id,organization_id,provider,display_name,environment,status,
 external_account_id,capabilities,last_success_at,setup_request_id,metadata)
 VALUES(owner_account,p_org,p_provider,p_label,CASE WHEN p_environment='live' THEN 'production' ELSE 'sandbox' END,
 'connected',external_identity,p_capabilities-'credential_fingerprint'-'fingerprint_key_id',now(),p_request,jsonb_build_object('payment_onboarding_version',1)) RETURNING * INTO c;
 INSERT INTO public.commerce_provider_accounts(connection_id,organization_id,provider_account_external_id,provider_account_label,status,metadata)
 VALUES(c.id,p_org,external_identity,p_label,'active',jsonb_build_object('payment_context_id',p_context,'payment_import_from',p_import_from::text,
 'payment_external_id',p_external,'payment_purpose','reconciliation','payment_ownership_state',coalesce(p_capabilities->>'ownership_state','merchant_verified'),
 'payment_claimed_external_id',CASE WHEN access_only THEN p_capabilities->>'claimed_gateway_id' ELSE NULL END,'payment_identity_method',p_capabilities->>'identity_method','payment_merchant_confirmation',access_only,
 'payment_confirmed_by',CASE WHEN access_only THEN p_actor::text ELSE NULL END,
 'payment_merchant_identity',CASE WHEN access_only THEN 'unverified' ELSE 'verified' END,
 'payment_key_fingerprint',CASE WHEN p_provider='nmi' THEN p_capabilities->>'credential_fingerprint' ELSE NULL END,
 'payment_fingerprint_key_id',CASE WHEN p_provider='nmi' THEN p_capabilities->>'fingerprint_key_id' ELSE NULL END)) RETURNING * INTO pa;
 INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
 VALUES(p_provider,external_identity,owner_account,p_org,c.id,pa.id);
 INSERT INTO public.commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext)
 VALUES(p_org,c.id,'api_key','database_encrypted',p_encrypted->>'keyId',(p_encrypted->>'version')::integer,
 (p_encrypted->>'iv')::bytea,(p_encrypted->>'ciphertext')::bytea);
 permitted:=public.commerce_schedule_permitted(p_org,c.id);
 INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,sync_frequency,payment_initial_through)
 VALUES(owner_account,p_org,c.id,pa.id,'payment_transactions',permitted,CASE WHEN permitted THEN 'enabled' ELSE 'ready' END,now(),'5_minutes',now());
 INSERT INTO public.tracekit_audit_events(actor_user_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,owner_account,p_org,'payment.connection_onboarded','commerce_provider_connection',c.id::text,'success','connectors.manage',p_request::text,
 jsonb_build_object('provider_account_id',pa.id,'business_context_id',p_context,'purpose','reconciliation'));
 RETURN jsonb_build_object('connectionId',c.id,'providerAccountId',pa.id,'reused',false);
END $$;



CREATE OR REPLACE FUNCTION public.payment_guard_nmi_access_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='commerce_provider_accounts' THEN
  IF (OLD.metadata->>'payment_ownership_state'='credential_scoped' OR OLD.metadata->>'payment_key_fingerprint' IS NOT NULL) AND (
   NEW.metadata->>'payment_ownership_state' IS DISTINCT FROM OLD.metadata->>'payment_ownership_state'
   OR NEW.provider_account_external_id IS DISTINCT FROM OLD.provider_account_external_id
   OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
   OR NEW.metadata->>'payment_merchant_identity' IS DISTINCT FROM OLD.metadata->>'payment_merchant_identity'
   OR NEW.metadata->>'payment_context_id' IS DISTINCT FROM OLD.metadata->>'payment_context_id'
   OR NEW.metadata->>'payment_external_id' IS DISTINCT FROM OLD.metadata->>'payment_external_id'
   OR NEW.metadata->>'payment_key_fingerprint' IS DISTINCT FROM OLD.metadata->>'payment_key_fingerprint'
   OR NEW.metadata->>'payment_fingerprint_key_id' IS DISTINCT FROM OLD.metadata->>'payment_fingerprint_key_id')
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='commerce_provider_connections' THEN
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE connection_id=OLD.id AND (metadata->>'payment_ownership_state'='credential_scoped' OR metadata->>'payment_key_fingerprint' IS NOT NULL))
   AND (NEW.provider IS DISTINCT FROM OLD.provider OR NEW.environment IS DISTINCT FROM OLD.environment
    OR NEW.external_account_id IS DISTINCT FROM OLD.external_account_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.setup_request_id IS DISTINCT FROM OLD.setup_request_id)
  THEN RAISE EXCEPTION 'nmi_access_binding_immutable' USING ERRCODE='42501'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE (connection_id=NEW.connection_id OR (TG_OP='UPDATE' AND connection_id=OLD.connection_id)) AND (metadata->>'payment_ownership_state'='credential_scoped' OR metadata->>'payment_key_fingerprint' IS NOT NULL)) THEN
   IF TG_OP='INSERT' THEN
    IF EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=NEW.connection_id)
    THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
   ELSIF NEW.secret_ciphertext IS DISTINCT FROM OLD.secret_ciphertext OR NEW.secret_iv IS DISTINCT FROM OLD.secret_iv
    OR NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id OR NEW.encryption_version IS DISTINCT FROM OLD.encryption_version
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.connection_id IS DISTINCT FROM OLD.connection_id
    OR NEW.credential_type IS DISTINCT FROM OLD.credential_type OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL)
   THEN RAISE EXCEPTION 'nmi_rotation_requires_new_access_binding' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;

COMMIT;
$accepted_source_20261222170849$]);
COMMIT;
