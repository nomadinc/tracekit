-- Accepted WS-022 contract 54c8910c766b4df2c45f2c269b9ff2548761be5c. Offline only.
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
