-- Offline proposal: explicit, tenant-authorized onboarding. No runtime readiness seeded.
BEGIN;
CREATE TABLE public.tracekit_publication_onboarding_runtime (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 revision text NOT NULL CHECK(revision ~ '^[0-9a-f]{40}$'),
 enabled boolean NOT NULL DEFAULT false,
 allow_scheduler_controls boolean NOT NULL DEFAULT false
);
CREATE TABLE public.tracekit_publication_onboarding_bindings (
 organization_id uuid NOT NULL, connection_id uuid NOT NULL, provider_account_id uuid NOT NULL,
 business_context_id text NOT NULL, account_id uuid NOT NULL,
 request_id uuid NOT NULL, actor_user_id uuid NOT NULL,
 import_from timestamptz NOT NULL, authority_sha256 text NOT NULL,
 runtime_revision text NOT NULL, prior_schedule_checkpoint jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,connection_id,provider_account_id),
 UNIQUE(organization_id,request_id),
 FOREIGN KEY(organization_id,connection_id,provider_account_id)
 REFERENCES public.tracekit_context_publication_routes(organization_id,connection_id,provider_account_id),
 FOREIGN KEY(organization_id,business_context_id)
 REFERENCES public.tracekit_business_contexts(organization_id,id)
);
-- Explicit account classification, verified against active provider identity and
-- authenticated finance authority. No provider implies an economic role.
CREATE TABLE public.tracekit_publication_financial_sources (
 organization_id uuid NOT NULL, connection_id uuid NOT NULL, provider_account_id uuid NOT NULL,
 business_context_id text NOT NULL, account_id uuid NOT NULL, provider text NOT NULL,
 purpose text NOT NULL CHECK(purpose IN('sales','fulfillment')),
 origin_connection_id uuid, origin_provider_account_id uuid,
 verified_by uuid NOT NULL, verification_sha256 text NOT NULL CHECK(verification_sha256 ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,connection_id,provider_account_id),
 FOREIGN KEY(organization_id,connection_id,provider_account_id)
 REFERENCES public.commerce_provider_accounts(organization_id,connection_id,id),
 FOREIGN KEY(organization_id,business_context_id) REFERENCES public.tracekit_business_contexts(organization_id,id),
 CHECK((purpose='sales' AND origin_connection_id IS NULL AND origin_provider_account_id IS NULL)
    OR (purpose='fulfillment' AND origin_connection_id IS NOT NULL AND origin_provider_account_id IS NOT NULL))
);
CREATE UNIQUE INDEX tracekit_publication_single_financial_origin
 ON public.tracekit_publication_financial_sources(organization_id,business_context_id) WHERE purpose='sales';
ALTER TABLE public.tracekit_publication_onboarding_runtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracekit_publication_onboarding_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracekit_publication_financial_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tracekit_publication_onboarding_runtime,
 public.tracekit_publication_onboarding_bindings,public.tracekit_publication_financial_sources FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.tracekit_publication_onboarding_runtime,
 public.tracekit_publication_onboarding_bindings,public.tracekit_publication_financial_sources TO service_role;

CREATE FUNCTION public.tracekit_onboard_commerce_publication(
 p_actor uuid,p_identity text,p_membership uuid,p_organization uuid,p_context text,
 p_connection uuid,p_provider_account uuid,p_request uuid,p_import_from timestamptz,
 p_runtime_revision text,p_correlation text,p_financial_purpose text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public SET row_security=on SET lock_timeout='2s' SET timezone='UTC'
AS $onboard$
DECLARE
 c public.commerce_provider_connections%ROWTYPE;
 b public.tracekit_business_contexts%ROWTYPE;
 m record; ready public.tracekit_publication_onboarding_runtime%ROWTYPE;
 existing public.tracekit_context_publication_routes%ROWTYPE;
 binding public.tracekit_publication_onboarding_bindings%ROWTYPE;
 source_config public.tracekit_publication_financial_sources%ROWTYPE;
 provider_account public.commerce_provider_accounts%ROWTYPE;
 purpose text; authority text; result_state text; route_exists boolean; binding_new boolean:=false;
 origin_connection uuid; origin_account uuid; origin_count integer; route_enabled boolean;
 prior_schedule jsonb;
BEGIN
 -- Runtime policy is installed only by a separately authorized host-first release.
 SELECT * INTO ready FROM public.tracekit_publication_onboarding_runtime
 WHERE singleton AND enabled AND revision=p_runtime_revision FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Publication runtime not approved' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_import_from IS NULL OR p_import_from<'2000-01-01'::timestamptz
    OR p_import_from>clock_timestamp() OR p_import_from<>date_trunc('day',p_import_from)
    OR nullif(btrim(p_correlation),'') IS NULL
 THEN RAISE EXCEPTION 'Invalid explicit onboarding import authority' USING ERRCODE='22023'; END IF;
 SELECT memberships.*,roles.role_key,roles.permissions INTO m
 FROM public.tracekit_memberships memberships JOIN public.tracekit_users u ON u.id=memberships.user_id
 JOIN public.tracekit_roles roles ON roles.id=memberships.role_id
 WHERE memberships.id=p_membership AND memberships.user_id=p_actor
 AND u.workos_user_id=p_identity AND u.status='active' AND memberships.status='active'
 AND memberships.effective_from<=now() AND (memberships.effective_until IS NULL OR memberships.effective_until>now())
 FOR SHARE OF memberships,u,roles;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.tracekit_permission_overrides o
     WHERE o.membership_id=p_membership AND o.effect='deny' AND o.capability='connectors.manage'
       AND (o.organization_id IS NULL OR o.organization_id=p_organization))
 OR NOT (m.role_key IN('platform-owner','platform-admin','organization-owner','organization-admin')
     OR 'connectors.manage'=ANY(m.permissions)
     OR EXISTS(SELECT 1 FROM public.tracekit_permission_overrides o WHERE o.membership_id=p_membership
       AND o.effect='allow' AND o.capability='connectors.manage'
       AND (o.organization_id IS NULL OR o.organization_id=p_organization)))
 THEN RAISE EXCEPTION 'Onboarding authority unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO b FROM public.tracekit_business_contexts WHERE id=p_context
 AND organization_id=p_organization AND status='active' FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.tracekit_organizations o
     JOIN public.tracekit_accounts a ON a.id=o.owning_account_id
     WHERE o.id=p_organization AND o.owning_account_id=b.account_id
     AND o.status='active' AND a.status='active')
 THEN RAISE EXCEPTION 'Onboarding context unavailable' USING ERRCODE='42501'; END IF;
 IF m.role_key IN('platform-owner','platform-admin') AND m.organization_id IS NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.tracekit_accounts WHERE id=m.account_id
      AND account_type='platform' AND status='active')
  THEN RAISE EXCEPTION 'Onboarding administrator unavailable' USING ERRCODE='42501'; END IF;
 ELSE
  IF m.organization_id IS DISTINCT FROM p_organization OR NOT EXISTS(
      SELECT 1 FROM public.tracekit_business_context_access WHERE membership_id=p_membership
      AND organization_id=p_organization AND business_context_id=p_context AND status='active')
  THEN RAISE EXCEPTION 'Onboarding tenant unavailable' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT * INTO c FROM public.commerce_provider_connections WHERE id=p_connection
 AND organization_id=p_organization AND account_id=b.account_id
 AND status='connected' AND provider IN('next29','shopify') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified onboarding connection unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO provider_account FROM public.commerce_provider_accounts WHERE id=p_provider_account
 AND organization_id=p_organization AND connection_id=p_connection AND status='active'
 AND provider_account_external_id NOT LIKE 'provisional:%' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified provider account unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('context-publication:'||
   p_organization::text||':'||p_connection::text||':'||p_provider_account::text,0));
 SELECT * INTO existing FROM public.tracekit_context_publication_routes
 WHERE organization_id=p_organization AND connection_id=p_connection AND provider_account_id=p_provider_account FOR UPDATE;
 route_exists:=FOUND;
 SELECT * INTO source_config FROM public.tracekit_publication_financial_sources
 WHERE organization_id=p_organization AND connection_id=p_connection AND provider_account_id=p_provider_account FOR UPDATE;
 IF FOUND THEN
  IF source_config.business_context_id IS DISTINCT FROM p_context OR source_config.account_id IS DISTINCT FROM b.account_id
     OR source_config.provider IS DISTINCT FROM c.provider
     OR (p_financial_purpose IS NOT NULL AND p_financial_purpose IS DISTINCT FROM source_config.purpose)
  THEN RAISE EXCEPTION 'Verified financial-source configuration conflict' USING ERRCODE='42501'; END IF;
  purpose:=source_config.purpose;
 ELSE
  -- An accepted legacy route is already an explicit, verified scope/purpose
  -- configuration. New accounts require an explicit finance-authorized choice.
  purpose:=CASE WHEN route_exists THEN existing.purpose ELSE p_financial_purpose END;
  IF purpose IS NULL OR purpose NOT IN('sales','fulfillment')
  THEN RAISE EXCEPTION 'Explicit verified financial-source configuration required' USING ERRCODE='42501'; END IF;
  IF p_financial_purpose IS NOT NULL AND p_financial_purpose IS DISTINCT FROM purpose
  THEN RAISE EXCEPTION 'Existing financial-source authority conflict' USING ERRCODE='42501'; END IF;
  IF NOT route_exists AND (EXISTS(SELECT 1 FROM public.tracekit_permission_overrides o
      WHERE o.membership_id=p_membership AND o.capability='financials.reconcile' AND o.effect='deny'
      AND (o.organization_id IS NULL OR o.organization_id=p_organization))
     OR NOT(m.role_key IN('platform-owner','platform-admin','organization-owner','organization-admin')
       OR 'financials.reconcile'=ANY(m.permissions)
       OR EXISTS(SELECT 1 FROM public.tracekit_permission_overrides o WHERE o.membership_id=p_membership
         AND o.capability='financials.reconcile' AND o.effect='allow'
         AND (o.organization_id IS NULL OR o.organization_id=p_organization))))
  THEN RAISE EXCEPTION 'Financial-source configuration authority unavailable' USING ERRCODE='42501'; END IF;
 END IF;
 -- The accepted guarded writer/readers support only these pairs. Shopify
 -- originating sales are recognized explicitly, never relabeled as fulfillment.
 IF NOT(c.provider='next29' AND purpose='sales' OR c.provider='shopify' AND purpose='fulfillment')
 THEN RAISE EXCEPTION 'Unsupported financial-source publication configuration: % %',c.provider,purpose USING ERRCODE='0A000'; END IF;
 IF source_config.connection_id IS NULL THEN
  IF purpose='fulfillment' THEN
   SELECT count(*),min(x.connection_id::text)::uuid,min(x.provider_account_id::text)::uuid
   INTO origin_count,origin_connection,origin_account FROM (
    SELECT DISTINCT r.connection_id,r.provider_account_id FROM public.tracekit_context_publication_routes r
     JOIN public.commerce_provider_connections pc ON pc.id=r.connection_id AND pc.organization_id=r.organization_id
     JOIN public.commerce_provider_accounts pa ON pa.id=r.provider_account_id AND pa.connection_id=pc.id AND pa.organization_id=r.organization_id
     WHERE r.organization_id=p_organization AND r.account_id=b.account_id AND r.business_context_id=p_context
      AND r.purpose='sales' AND pc.provider='next29' AND pc.status='connected' AND pa.status='active'
   ) x;
   IF origin_count<>1 THEN RAISE EXCEPTION 'Verified originating sales source unavailable or ambiguous' USING ERRCODE='42501'; END IF;
  END IF;
  INSERT INTO public.tracekit_publication_financial_sources(organization_id,connection_id,provider_account_id,
   business_context_id,account_id,provider,purpose,origin_connection_id,origin_provider_account_id,verified_by,verification_sha256)
  VALUES(p_organization,p_connection,p_provider_account,p_context,b.account_id,c.provider,purpose,origin_connection,origin_account,
   p_actor,encode(sha256(convert_to(jsonb_build_object('connection',to_jsonb(c),'provider_account',to_jsonb(provider_account),
    'context',p_context,'purpose',purpose,'actor',p_actor,'membership',p_membership,'runtime',p_runtime_revision)::text,'UTF8')),'hex'));
 END IF;
 IF route_exists THEN
  IF existing.business_context_id IS DISTINCT FROM p_context OR existing.account_id IS DISTINCT FROM b.account_id
     OR existing.purpose IS DISTINCT FROM purpose
  THEN RAISE EXCEPTION 'Existing publication authority conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO binding FROM public.tracekit_publication_onboarding_bindings
   WHERE organization_id=p_organization AND connection_id=p_connection AND provider_account_id=p_provider_account;
  IF FOUND AND (binding.import_from IS DISTINCT FROM p_import_from OR binding.business_context_id IS DISTINCT FROM p_context
       OR binding.account_id IS DISTINCT FROM b.account_id OR binding.authority_sha256 IS DISTINCT FROM existing.authority_sha256)
  THEN RAISE EXCEPTION 'Existing onboarding import authority conflict' USING ERRCODE='42501'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_publication_onboarding_bindings
   WHERE organization_id=p_organization AND request_id=p_request
    AND (connection_id<>p_connection OR provider_account_id<>p_provider_account))
 OR EXISTS(SELECT 1 FROM public.platform_orders WHERE connection_id=p_connection AND provider_account_id=p_provider_account
   AND (organization_id IS DISTINCT FROM p_organization OR account_id IS DISTINCT FROM b.account_id
     OR (business_context_id IS NOT NULL AND business_context_id<>p_context)))
 THEN RAISE EXCEPTION 'Existing source ownership conflict' USING ERRCODE='42501'; END IF;
 IF route_exists THEN
  authority:=existing.authority_sha256;route_enabled:=existing.enabled;
 ELSE
  authority:=encode(sha256(convert_to(jsonb_build_object('version',1,'organization',p_organization,
   'account',b.account_id,'context',p_context,'connection',p_connection,'provider_account',p_provider_account,
   'purpose',purpose,'request',p_request,'import_from',p_import_from,'actor',p_actor,'runtime',p_runtime_revision)::text,'UTF8')),'hex');
 INSERT INTO public.tracekit_context_publication_routes(organization_id,account_id,business_context_id,
   connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
 VALUES(p_organization,b.account_id,p_context,p_connection,p_provider_account,purpose,true,p_import_from,authority);
  route_enabled:=true;
 END IF;
 IF binding.connection_id IS NULL THEN
 -- First binding authorizes the explicit initial import floor even when a
 -- legacy schedule already has a recent checkpoint. Never reset a live lease,
 -- never change enabled/paused state, and preserve the prior cursor for audit.
 SELECT jsonb_build_object('id',s.id,'successful_through_at',s.successful_through_at,
   'active_window_start_at',s.active_window_start_at,'active_window_end_at',s.active_window_end_at,
   'resume_cursor',s.resume_cursor,'lease_owner',s.lease_owner,'lease_expires_at',s.lease_expires_at)
 INTO prior_schedule FROM public.commerce_sync_schedules s
 WHERE s.connection_id=p_connection AND s.provider_account_id=p_provider_account AND s.resource='next29_orders'
 FOR UPDATE;
 IF prior_schedule->>'lease_owner' IS NOT NULL OR prior_schedule->>'lease_expires_at' IS NOT NULL
 THEN RAISE EXCEPTION 'Existing initial import lease is active; wait for completion' USING ERRCODE='42501'; END IF;
 IF prior_schedule IS NOT NULL THEN
  UPDATE public.commerce_sync_schedules SET successful_through_at=NULL,active_window_start_at=NULL,
   active_window_end_at=NULL,resume_cursor=NULL WHERE id=(prior_schedule->>'id')::uuid;
 END IF;
 INSERT INTO public.tracekit_publication_onboarding_bindings(organization_id,connection_id,provider_account_id,
   business_context_id,account_id,request_id,actor_user_id,import_from,authority_sha256,runtime_revision,prior_schedule_checkpoint)
 VALUES(p_organization,p_connection,p_provider_account,p_context,b.account_id,p_request,p_actor,p_import_from,authority,p_runtime_revision,prior_schedule);
  binding_new:=true;
 END IF;
 result_state:='bound';
 IF c.provider='next29' THEN
  -- Only new control/schedule rows. Existing disabled/paused state is never reopened.
  IF ready.allow_scheduler_controls AND route_enabled THEN
   INSERT INTO public.tracekit_production_controls(account_id,organization_id,capability,activation_state,
     reason_code,changed_by_context,metadata)
   VALUES(b.account_id,p_organization,'commerce_scheduler','enabled','authorized_onboarding','server',
     jsonb_build_object('runtime_revision',p_runtime_revision))
   ON CONFLICT(organization_id,capability) DO NOTHING;
  END IF;
  IF public.commerce_schedule_permitted(p_organization,p_connection) THEN
   INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,
     resource,enabled,activation_state,next_overlap_at,sync_frequency)
   VALUES(b.account_id,p_organization,p_connection,p_provider_account,'next29_orders',route_enabled,
     CASE WHEN route_enabled THEN 'enabled' ELSE 'disabled' END,now(),'5_minutes')
   ON CONFLICT(connection_id,provider_account_id,resource) DO NOTHING;
   IF EXISTS(SELECT 1 FROM public.commerce_sync_schedules WHERE connection_id=p_connection AND provider_account_id=p_provider_account
      AND resource='next29_orders' AND enabled AND activation_state='enabled') AND route_enabled THEN result_state:='scheduled';
   ELSE result_state:='scheduler_held'; END IF;
  ELSE result_state:='scheduler_held'; END IF;
 END IF;
 IF binding_new THEN
 INSERT INTO public.tracekit_audit_events(actor_user_id,authenticated_identity_id,account_id,organization_id,
   action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,p_identity,b.account_id,p_organization,'commerce.publication_onboarded','commerce_provider_connection',
   p_connection::text,'success','connectors.manage',p_correlation,
   jsonb_build_object('business_context_id',p_context,'provider_account_id',p_provider_account,
     'authority_sha256',authority,'import_from',p_import_from,'runtime_revision',p_runtime_revision,
     'purpose',purpose,'adopted_legacy_route',route_exists));
 END IF;
 RETURN jsonb_build_object('business_context_id',p_context,'connection_id',p_connection,
   'provider_account_id',p_provider_account,'state',result_state,'purpose',purpose,
   'existing_route_preserved',route_exists,'import_from',p_import_from,
   'historical_publication_requires_approval',route_exists AND p_import_from<existing.forward_from,
   'forward_from',CASE WHEN route_exists THEN existing.forward_from ELSE p_import_from END);
END $onboard$;
REVOKE ALL ON FUNCTION public.tracekit_onboard_commerce_publication(uuid,text,uuid,uuid,text,uuid,uuid,uuid,timestamptz,text,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tracekit_onboard_commerce_publication(uuid,text,uuid,uuid,text,uuid,uuid,uuid,timestamptz,text,text,text)
 TO service_role;
COMMIT;
