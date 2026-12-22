-- TEST ONLY. Normal private keys have passed the adapter proof separately.
-- This exercises the real-schema persistence/authorization hold, not a live key.
CREATE TABLE payment_test.nmi_access(organization uuid,connection uuid,provider_account uuid,external text);
GRANT SELECT,INSERT ON payment_test.nmi_access TO service_role;
SET ROLE service_role;
DO $$
DECLARE t record; other_t record; c jsonb; lease jsonb; s uuid; receipt jsonb; observations jsonb; n integer; access_id text; held_id uuid; expected_denials integer:=0; snapshot jsonb; corrected_connection uuid;
BEGIN
 FOR t IN SELECT * FROM payment_test.actors LOOP
  FOR n IN 1..2 LOOP
   access_id:='provisional:nmi-access:'||gen_random_uuid()::text;
   c:=public.payment_onboard_nmi_access_v1(t.actor,t.identity,t.membership,t.organization,t.context,gen_random_uuid(),'nmi','live','Normal merchant key',access_id,'2026-12-01',
    jsonb_build_object('supported',jsonb_build_array('payments','refunds'),'unavailable',jsonb_build_array('fees','chargebacks'),'ownership_state','credential_scoped','identity_method','merchant_query_access','claimed_gateway_id',(200000+n)::text,'merchant_confirmation',true,'credential_fingerprint',encode(sha256(convert_to('synthetic-keyed-fixture-'||t.organization||'-'||n,'UTF8')),'hex'),'fingerprint_key_id','synthetic'),
    jsonb_build_object('keyId','synthetic','version',1,'iv','\x'||repeat('11',12),'ciphertext','\x'||repeat('22',32)));
   INSERT INTO payment_test.nmi_access VALUES(t.organization,(c->>'connectionId')::uuid,(c->>'providerAccountId')::uuid,access_id);
   SELECT id INTO s FROM public.commerce_sync_schedules WHERE connection_id=(c->>'connectionId')::uuid;
   lease:=public.payment_claim_schedule(s,'nmi-key-native',clock_timestamp());
   IF lease IS NULL THEN RAISE EXCEPTION 'NMI access schedule unavailable'; END IF;
   receipt:=jsonb_build_object('payloadHash',repeat('c',64),'byteSize',2,'storageReference','commerce-evidence/'||t.organization||'/'||(c->>'connectionId')||'/'||(c->>'providerAccountId')||'/payment_page/'||repeat('c',64));
   observations:=jsonb_build_array(jsonb_build_object('sourceEventId','overlap-private-key','transactionId','overlap-private-key','parentTransactionId',NULL,'kind','payment','amount','23.45','currency','USD','occurredAt','2026-12-01T12:00:00Z','qualification','processor_evidence','salesRevenue',false,'fingerprint',repeat('d',64)));
   PERFORM public.payment_commit_page(s,lease->>'leaseOwner',(lease->>'runId')::uuid,(lease->>'credentialId')::uuid,lease->'cursor',NULL,receipt,observations,
    '{"supported":["payments","refunds"],"unavailable":["fees","chargebacks"],"ownership_state":"merchant_verified"}');
   SELECT id INTO held_id FROM public.payment_transactions WHERE connection_id=(c->>'connectionId')::uuid AND source_event_id='overlap-private-key' AND qualification='review_required';
   IF held_id IS NULL THEN RAISE EXCEPTION 'Unverified NMI financial qualification escaped'; END IF;
   BEGIN
    PERFORM public.payment_link_canonical_event(t.actor,t.identity,t.membership,t.organization,t.context,(c->>'connectionId')::uuid,held_id,gen_random_uuid(),'merchant confirmation does not verify Gateway ownership');
    RAISE EXCEPTION 'Unverified NMI canonical link accepted';
   EXCEPTION WHEN insufficient_privilege THEN expected_denials:=expected_denials+1;
   END;
  END LOOP;
 END LOOP;
 SELECT * INTO t FROM payment_test.actors LIMIT 1;
 SELECT * INTO other_t FROM payment_test.actors WHERE organization<>t.organization LIMIT 1;
 SELECT external INTO access_id FROM payment_test.nmi_access WHERE organization=t.organization LIMIT 1;
 BEGIN
  PERFORM public.payment_onboard_nmi_access_v1(other_t.actor,other_t.identity,other_t.membership,other_t.organization,other_t.context,gen_random_uuid(),'nmi','live','Foreign key claim',access_id,'2026-12-01',
    jsonb_build_object('supported',jsonb_build_array('payments'),'unavailable',jsonb_build_array('fees','chargebacks'),'ownership_state','credential_scoped','identity_method','merchant_query_access','claimed_gateway_id','500001','merchant_confirmation',true,'credential_fingerprint',(SELECT metadata->>'payment_key_fingerprint' FROM public.commerce_provider_accounts WHERE provider_account_external_id=access_id),'fingerprint_key_id','synthetic'),
    jsonb_build_object('keyId','synthetic','version',1,'iv','\x'||repeat('11',12),'ciphertext','\x'||repeat('22',32)));
  RAISE EXCEPTION 'Foreign private-key access binding accepted';
 EXCEPTION WHEN insufficient_privilege THEN expected_denials:=expected_denials+1;
 END;
 -- A claimed Gateway ID cannot take over a known legacy merchant registration.
 BEGIN
  PERFORM public.payment_onboard_nmi_access_v1(t.actor,t.identity,t.membership,t.organization,t.context,gen_random_uuid(),'nmi','live','Legacy claim','provisional:nmi-access:'||gen_random_uuid()::text,'2026-12-01',
    '{"supported":["payments"],"unavailable":["fees","chargebacks"],"ownership_state":"credential_scoped","identity_method":"merchant_query_access","claimed_gateway_id":"full-schema-legacy-2","merchant_confirmation":true,"credential_fingerprint":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","fingerprint_key_id":"synthetic"}',
    jsonb_build_object('keyId','synthetic','version',1,'iv','\x'||repeat('11',12),'ciphertext','\x'||repeat('22',32)));
  RAISE EXCEPTION 'Legacy registration adopted';
 EXCEPTION WHEN insufficient_privilege THEN expected_denials:=expected_denials+1;
 END;
 SELECT connection INTO corrected_connection FROM payment_test.nmi_access WHERE organization=t.organization LIMIT 1;
 PERFORM public.payment_update_nmi_claim(t.actor,t.identity,t.membership,t.organization,t.context,corrected_connection,'corrected-portal-id',true);
 IF NOT EXISTS(SELECT 1 FROM public.commerce_provider_accounts WHERE connection_id=corrected_connection AND metadata->>'payment_claimed_external_id'='corrected-portal-id' AND metadata->>'payment_ownership_state'='credential_scoped') THEN RAISE EXCEPTION 'Claim correction changed assurance'; END IF;
 BEGIN
  PERFORM public.payment_update_nmi_claim(other_t.actor,other_t.identity,other_t.membership,other_t.organization,other_t.context,corrected_connection,'foreign-claim',true);
  RAISE EXCEPTION 'Foreign claim correction accepted';
 EXCEPTION WHEN insufficient_privilege THEN expected_denials:=expected_denials+1;
 END;
 -- Exercise the actual shared rotation RPC and assurance protection as service_role.
 BEGIN
  UPDATE public.commerce_provider_accounts SET metadata=metadata||'{"payment_ownership_state":"merchant_verified"}'::jsonb WHERE connection_id=corrected_connection;
  RAISE EXCEPTION 'Unverified assurance was promoted';
 EXCEPTION WHEN insufficient_privilege THEN expected_denials:=expected_denials+1;
 END;
 BEGIN
  PERFORM public.rotate_commerce_provider_credential(t.organization,corrected_connection,
   (SELECT id FROM public.commerce_provider_credentials WHERE connection_id=corrected_connection AND revoked_at IS NULL),'api_key','synthetic',1,decode(repeat('33',12),'hex'),decode(repeat('44',32),'hex'));
  RAISE EXCEPTION 'Unverified rotation retained account continuity';
 EXCEPTION WHEN insufficient_privilege THEN expected_denials:=expected_denials+1;
 END;
 IF NOT EXISTS(SELECT 1 FROM public.commerce_provider_credentials WHERE connection_id=corrected_connection AND revoked_at IS NULL)
 THEN RAISE EXCEPTION 'Failed rotation left orphan revocation'; END IF;
 IF expected_denials<>9 THEN RAISE EXCEPTION 'NMI denial count differs'; END IF;
 IF EXISTS(SELECT 1 FROM public.conversions WHERE connection_id IN(SELECT connection FROM payment_test.nmi_access)) THEN RAISE EXCEPTION 'NMI access originated money'; END IF;
 IF EXISTS(SELECT 1 FROM public.commerce_provider_account_bindings WHERE provider='nmi' AND external_account_id IN('200001','200002')) THEN RAISE EXCEPTION 'Portal claim became merchant identity'; END IF;
END $$;
RESET ROLE;
SELECT json_build_object('status','PASS','tenants',2,'nmi_accounts',4,'held_observations',4,'merchant_gateway_bindings_created',0,'cross_tenant_key_and_legacy_claim_denials',2,'canonical_denials',4,'new_monetary_events',0,'partner_access_required',false,'self_service_claim_correction',true,'foreign_claim_correction_denials',1,'direct_assurance_promotion_denied',true,'shared_rotation_rpc_denied_atomically',true);
