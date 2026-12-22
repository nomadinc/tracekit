-- TEST ONLY: the database must be the disposable full application replay.
DO $$
DECLARE before_image jsonb; after_image jsonb; o uuid;
BEGIN
 SELECT snapshot INTO before_image FROM payment_test.legacy_before;
 SELECT organization_id INTO o FROM public.commerce_provider_connections WHERE external_account_id='full-schema-legacy-1';
 SELECT jsonb_build_object(
 'connections',(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM public.commerce_provider_connections c WHERE organization_id=o),
 'accounts',(SELECT jsonb_agg(to_jsonb(pa) ORDER BY id) FROM public.commerce_provider_accounts pa WHERE organization_id=o),
 'bindings',(SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM public.commerce_provider_account_bindings b WHERE organization_id=o),
 'financial',(SELECT jsonb_agg(jsonb_build_array(platform,account_id,transaction_id,event_type,amount,currency,workspace_id)) FROM public.payment_transactions WHERE transaction_id='unchanged-legacy-financial-event')) INTO after_image;
 IF before_image IS DISTINCT FROM after_image THEN RAISE EXCEPTION 'Legacy migration preimage changed'; END IF;
 IF has_function_privilege('authenticated','public.payment_onboard_connection(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.payment_link_canonical_event(uuid,text,uuid,uuid,text,uuid,uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Browser RPC exposure'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS payment_test.actors(actor uuid,identity text,membership uuid,organization uuid,account uuid,context text);
CREATE TABLE IF NOT EXISTS payment_test.connections(organization uuid,connection uuid,provider_account uuid,provider text,external text);
DO $$
DECLARE a uuid; o uuid; u uuid; m uuid; r uuid; context_id text; i integer;
BEGIN
 IF EXISTS(SELECT 1 FROM payment_test.actors) THEN RETURN; END IF;
 SELECT id INTO r FROM public.tracekit_roles WHERE role_key='organization-admin';
 IF r IS NULL THEN RAISE EXCEPTION 'Real organization-admin role absent'; END IF;
 FOR i IN 1..2 LOOP
  a:=gen_random_uuid();o:=gen_random_uuid();u:=gen_random_uuid();m:=gen_random_uuid();context_id:='full-payment-'||o;
  INSERT INTO public.tracekit_accounts(id,account_type,name) VALUES(a,'client','Synthetic payment tenant');
  INSERT INTO public.tracekit_organizations(id,owning_account_id,name) VALUES(o,a,'Synthetic payment tenant');
  INSERT INTO public.tracekit_users(id,workos_user_id,primary_email,display_name) VALUES(u,'synthetic-'||u,'synthetic-'||i||'@example.invalid','Synthetic provider owner');
  INSERT INTO public.tracekit_memberships(id,user_id,organization_id,role_id) VALUES(m,u,o,r);
  INSERT INTO public.tracekit_business_contexts(id,account_id,organization_id,name) VALUES(context_id,a,o,'Synthetic payment context');
  INSERT INTO public.tracekit_business_context_access(membership_id,organization_id,business_context_id) VALUES(m,o,context_id);
  -- Synthetic test data ONLY; no existing/prod control is updated.
  INSERT INTO public.tracekit_production_controls(account_id,organization_id,capability,activation_state) VALUES(a,o,'commerce_scheduler','enabled');
  INSERT INTO payment_test.actors VALUES(u,'synthetic-'||u,m,o,a,context_id);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA payment_test TO service_role;
GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA payment_test TO service_role;
SET ROLE service_role;
DO $$
DECLARE t record; other_t record; result jsonb; provider text; n integer; s uuid; lease jsonb; receipt jsonb; rows jsonb; duplicate_result jsonb; failures integer:=0; observation uuid; canonical_event uuid; canonical_order uuid; commerce_connection uuid; commerce_account uuid; linked jsonb;
BEGIN
 FOR t IN SELECT * FROM payment_test.actors LOOP
  FOR provider IN SELECT unnest(ARRAY['paypal','stripe']) LOOP
   FOR n IN 1..2 LOOP
    result:=public.payment_onboard_connection(t.actor,t.identity,t.membership,t.organization,t.context,gen_random_uuid(),provider,'live','Synthetic merchant',provider||'-'||t.organization||'-'||n,'2026-12-01',
     '{"supported":["payments","refunds","fees"],"unavailable":["chargebacks"]}',jsonb_build_object('keyId','synthetic','version',1,'iv','\x'||repeat('11',12),'ciphertext','\x'||repeat('22',32)));
    INSERT INTO payment_test.connections VALUES(t.organization,(result->>'connectionId')::uuid,(result->>'providerAccountId')::uuid,provider,provider||'-'||t.organization||'-'||n);
    SELECT id INTO s FROM public.commerce_sync_schedules WHERE connection_id=(result->>'connectionId')::uuid;
    lease:=public.payment_claim_schedule(s,'full-schema-proof',clock_timestamp());
    IF lease IS NULL THEN RAISE EXCEPTION 'Eligible full-schema schedule did not claim'; END IF;
    receipt:=jsonb_build_object('payloadHash',repeat('a',64),'byteSize',2,'storageReference','commerce-evidence/'||t.organization||'/'||(result->>'connectionId')||'/'||(result->>'providerAccountId')||'/payment_page/'||repeat('a',64));
    rows:=jsonb_build_array(jsonb_build_object('sourceEventId','same-refund-id','transactionId','same-provider-refund','parentTransactionId','same-parent-charge',
     'kind','refund','amount','-3.25','currency','USD','occurredAt','2026-12-01T12:00:00Z','qualification','processor_evidence','salesRevenue',false,'fingerprint',repeat('b',64)));
    PERFORM public.payment_retain_evidence(s,lease->>'leaseOwner',(lease->>'runId')::uuid,receipt);
    PERFORM public.payment_commit_page(s,lease->>'leaseOwner',(lease->>'runId')::uuid,(lease->>'credentialId')::uuid,lease->'cursor',NULL,receipt,rows);
    -- Existing canonical financial engine owns the event. The payment bridge
    -- adds exact corroboration, never another financial row.
    canonical_event:=gen_random_uuid();canonical_order:=gen_random_uuid();commerce_connection:=gen_random_uuid();commerce_account:=gen_random_uuid();
    INSERT INTO public.commerce_provider_connections(id,account_id,organization_id,provider,display_name,environment,status,external_account_id)
    VALUES(commerce_connection,t.account,t.organization,'commas','Synthetic canonical commerce','production','connected',commerce_connection::text);
    INSERT INTO public.commerce_provider_accounts(id,organization_id,connection_id,provider_account_external_id,status)
    VALUES(commerce_account,t.organization,commerce_connection,commerce_account::text,'active');
    INSERT INTO public.platform_orders(platform,platform_order_id,order_ts,status,currency,workspace_id,account_id,organization_id,connection_id,provider_account_id,canonical_order_id,business_context_id,gross_amount)
    VALUES('commas',canonical_order::text,now(),'completed','USD',t.organization::text,t.account,t.organization,commerce_connection,commerce_account,canonical_order,t.context,10);
    INSERT INTO public.conversions(id,status,amount,currency,ledger_type,platform,workspace_id,account_id,organization_id,connection_id,provider_account_id,canonical_order_id,processor_account_id,source_event_id,transaction_id,reconciliation_state,data_quality_state)
    VALUES(canonical_event,'observed',-3.25,'USD','refund',provider,t.organization::text,t.account,t.organization,(result->>'connectionId')::uuid,(result->>'providerAccountId')::uuid,canonical_order,
    provider||'-'||t.organization||'-'||n,'same-refund-id','same-provider-refund','observed','verified');
    SELECT id INTO observation FROM public.payment_transactions WHERE connection_id=(result->>'connectionId')::uuid AND source_event_id='same-refund-id';
    linked:=public.payment_link_canonical_event(t.actor,t.identity,t.membership,t.organization,t.context,(result->>'connectionId')::uuid,observation,canonical_event,'Exact account and immutable refund reference reviewed');
    IF (linked->>'economicWrites')::integer<>0 OR jsonb_array_length(public.payment_canonical_events(t.actor,t.identity,t.membership,t.organization,t.context,(result->>'connectionId')::uuid))<>1 THEN RAISE EXCEPTION 'Canonical corroboration failed'; END IF;
    linked:=public.payment_link_canonical_event(t.actor,t.identity,t.membership,t.organization,t.context,(result->>'connectionId')::uuid,observation,canonical_event,'Replay exact immutable refund reference');
    IF NOT (linked->>'reused')::boolean THEN RAISE EXCEPTION 'Canonical replay duplicated'; END IF;
    -- Next29 publication is owned by the existing PR586 kernel, not this bridge.
    UPDATE public.platform_orders SET platform='next29' WHERE canonical_order_id=canonical_order;
    IF jsonb_array_length(public.payment_canonical_events(t.actor,t.identity,t.membership,t.organization,t.context,(result->>'connectionId')::uuid))<>0 THEN RAISE EXCEPTION 'Unpublished Next29 order leaked'; END IF;
    UPDATE public.platform_orders SET platform='commas' WHERE canonical_order_id=canonical_order;
    BEGIN
     PERFORM public.payment_commit_page(s,lease->>'leaseOwner',(lease->>'runId')::uuid,(lease->>'credentialId')::uuid,lease->'cursor',NULL,receipt,rows);
     RAISE EXCEPTION 'Replay lease unexpectedly accepted';
    EXCEPTION WHEN serialization_failure THEN failures:=failures+1;
    END;
   END LOOP;
  END LOOP;
 END LOOP;
 IF failures<>8 THEN RAISE EXCEPTION 'Replay denial count wrong'; END IF;
 SELECT * INTO t FROM payment_test.actors LIMIT 1; SELECT * INTO other_t FROM payment_test.actors WHERE organization<>t.organization LIMIT 1;
 BEGIN
  PERFORM public.payment_onboard_connection(t.actor,t.identity,t.membership,t.organization,other_t.context,gen_random_uuid(),'paypal','live','Foreign context','foreign','2026-12-01',
   '{}',jsonb_build_object('keyId','synthetic','version',1,'iv','\x'||repeat('11',12),'ciphertext','\x'||repeat('22',32)));
  RAISE EXCEPTION 'Foreign context unexpectedly accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF (SELECT count(*) FROM public.payment_transactions WHERE connection_id IN(SELECT connection FROM payment_test.connections))<>8
 OR EXISTS(SELECT 1 FROM public.payment_transactions WHERE connection_id IN(SELECT connection FROM payment_test.connections) AND workspace_id<>organization_id::text)
 THEN RAISE EXCEPTION 'Scoped persistence/dedupe failed'; END IF;
 IF (SELECT count(*) FROM public.conversions WHERE connection_id IN(SELECT connection FROM payment_test.connections))<>8 THEN RAISE EXCEPTION 'Duplicate economic publication'; END IF;
END $$;
RESET ROLE;
SELECT json_build_object('status','PASS','tenants',2,'merchant_accounts_per_tenant_per_provider',2,'providers',ARRAY['paypal','stripe'],'scoped_observations',8,'replay_denials',8,'legacy_connections_preserved',12,'canonical_fixture_events',8,'canonical_corroborations',8,'next29_unpublished_denials',8,'new_monetary_events_by_payment_import_or_link',0);
