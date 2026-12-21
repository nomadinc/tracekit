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
 runtime_revision text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,connection_id,provider_account_id),
 UNIQUE(organization_id,request_id),
 FOREIGN KEY(organization_id,connection_id,provider_account_id)
 REFERENCES public.tracekit_context_publication_routes(organization_id,connection_id,provider_account_id),
 FOREIGN KEY(organization_id,business_context_id)
 REFERENCES public.tracekit_business_contexts(organization_id,id)
);
ALTER TABLE public.tracekit_publication_onboarding_runtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracekit_publication_onboarding_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tracekit_publication_onboarding_runtime,
 public.tracekit_publication_onboarding_bindings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.tracekit_publication_onboarding_runtime,
 public.tracekit_publication_onboarding_bindings TO service_role;

CREATE FUNCTION public.tracekit_onboard_commerce_publication(
 p_actor uuid,p_identity text,p_membership uuid,p_organization uuid,p_context text,
 p_connection uuid,p_provider_account uuid,p_request uuid,p_import_from timestamptz,
 p_runtime_revision text,p_correlation text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public SET row_security=on SET lock_timeout='2s' SET timezone='UTC'
AS $onboard$
DECLARE
 c public.commerce_provider_connections%ROWTYPE;
 b public.tracekit_business_contexts%ROWTYPE;
 m record; ready public.tracekit_publication_onboarding_runtime%ROWTYPE;
 existing public.tracekit_context_publication_routes%ROWTYPE;
 binding public.tracekit_publication_onboarding_bindings%ROWTYPE;
 purpose text; authority text; result_state text;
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
 PERFORM 1 FROM public.commerce_provider_accounts WHERE id=p_provider_account
 AND organization_id=p_organization AND connection_id=p_connection AND status='active'
 AND provider_account_external_id NOT LIKE 'provisional:%' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified provider account unavailable' USING ERRCODE='42501'; END IF;
 purpose:=CASE WHEN c.provider='next29' THEN 'sales' ELSE 'fulfillment' END;
 PERFORM pg_advisory_xact_lock(hashtextextended('context-publication:'||
   p_organization::text||':'||p_connection::text||':'||p_provider_account::text,0));
 SELECT * INTO existing FROM public.tracekit_context_publication_routes
 WHERE organization_id=p_organization AND connection_id=p_connection AND provider_account_id=p_provider_account FOR UPDATE;
 IF FOUND THEN
  IF existing.business_context_id IS DISTINCT FROM p_context OR existing.account_id IS DISTINCT FROM b.account_id
     OR existing.purpose IS DISTINCT FROM purpose
  THEN RAISE EXCEPTION 'Existing publication authority conflict' USING ERRCODE='42501'; END IF;
  SELECT * INTO binding FROM public.tracekit_publication_onboarding_bindings
   WHERE organization_id=p_organization AND connection_id=p_connection AND provider_account_id=p_provider_account;
  IF FOUND AND binding.request_id=p_request AND binding.import_from<>p_import_from
  THEN RAISE EXCEPTION 'Idempotency authority conflict' USING ERRCODE='42501'; END IF;
  -- Reconnect never changes an existing cutoff, authority, disabled route or schedule hold.
  RETURN jsonb_build_object('business_context_id',p_context,'connection_id',p_connection,
    'provider_account_id',p_provider_account,'state','existing_route_preserved','forward_from',existing.forward_from);
 END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_publication_onboarding_bindings
   WHERE organization_id=p_organization AND request_id=p_request)
 OR EXISTS(SELECT 1 FROM public.platform_orders WHERE connection_id=p_connection AND provider_account_id=p_provider_account
   AND (organization_id IS DISTINCT FROM p_organization OR account_id IS DISTINCT FROM b.account_id
     OR (business_context_id IS NOT NULL AND business_context_id<>p_context)))
 THEN RAISE EXCEPTION 'Existing source ownership conflict' USING ERRCODE='42501'; END IF;
 authority:=encode(sha256(convert_to(jsonb_build_object('version',1,'organization',p_organization,
   'account',b.account_id,'context',p_context,'connection',p_connection,'provider_account',p_provider_account,
   'purpose',purpose,'request',p_request,'import_from',p_import_from,'actor',p_actor,'runtime',p_runtime_revision)::text,'UTF8')),'hex');
 INSERT INTO public.tracekit_context_publication_routes(organization_id,account_id,business_context_id,
   connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
 VALUES(p_organization,b.account_id,p_context,p_connection,p_provider_account,purpose,true,p_import_from,authority);
 INSERT INTO public.tracekit_publication_onboarding_bindings(organization_id,connection_id,provider_account_id,
   business_context_id,account_id,request_id,actor_user_id,import_from,authority_sha256,runtime_revision)
 VALUES(p_organization,p_connection,p_provider_account,p_context,b.account_id,p_request,p_actor,p_import_from,authority,p_runtime_revision);
 result_state:='bound';
 IF c.provider='next29' THEN
  -- Only new control/schedule rows. Existing disabled/paused state is never reopened.
  IF ready.allow_scheduler_controls THEN
   INSERT INTO public.tracekit_production_controls(account_id,organization_id,capability,activation_state,
     reason_code,changed_by_context,metadata)
   VALUES(b.account_id,p_organization,'commerce_scheduler','enabled','authorized_onboarding','server',
     jsonb_build_object('runtime_revision',p_runtime_revision))
   ON CONFLICT(organization_id,capability) DO NOTHING;
  END IF;
  IF public.commerce_schedule_permitted(p_organization,p_connection) THEN
   INSERT INTO public.commerce_sync_schedules(account_id,organization_id,connection_id,provider_account_id,
     resource,enabled,activation_state,next_overlap_at,sync_frequency)
   VALUES(b.account_id,p_organization,p_connection,p_provider_account,'next29_orders',true,'enabled',now(),'5_minutes')
   ON CONFLICT(connection_id,provider_account_id,resource) DO NOTHING;
   IF EXISTS(SELECT 1 FROM public.commerce_sync_schedules WHERE connection_id=p_connection AND provider_account_id=p_provider_account
      AND resource='next29_orders' AND enabled AND activation_state='enabled') THEN result_state:='scheduled';
   ELSE result_state:='scheduler_held'; END IF;
  ELSE result_state:='scheduler_held'; END IF;
 END IF;
 INSERT INTO public.tracekit_audit_events(actor_user_id,authenticated_identity_id,account_id,organization_id,
   action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 VALUES(p_actor,p_identity,b.account_id,p_organization,'commerce.publication_onboarded','commerce_provider_connection',
   p_connection::text,'success','connectors.manage',p_correlation,
   jsonb_build_object('business_context_id',p_context,'provider_account_id',p_provider_account,
     'authority_sha256',authority,'import_from',p_import_from,'runtime_revision',p_runtime_revision));
 RETURN jsonb_build_object('business_context_id',p_context,'connection_id',p_connection,
   'provider_account_id',p_provider_account,'state',result_state,'forward_from',p_import_from);
END $onboard$;
REVOKE ALL ON FUNCTION public.tracekit_onboard_commerce_publication(uuid,text,uuid,uuid,text,uuid,uuid,uuid,timestamptz,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tracekit_onboard_commerce_publication(uuid,text,uuid,uuid,text,uuid,uuid,uuid,timestamptz,text,text)
 TO service_role;
COMMIT;
