-- TEST ONLY: synthetic twelve-connection positive control, before payment DDL.
CREATE SCHEMA IF NOT EXISTS payment_test;
CREATE TABLE IF NOT EXISTS payment_test.legacy_before(snapshot jsonb NOT NULL);
DO $$
DECLARE a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); c uuid; pa uuid; i integer; provider text; state text;
BEGIN
 INSERT INTO public.tracekit_accounts(id,account_type,name) VALUES(a,'client','Synthetic NH compatibility');
 INSERT INTO public.tracekit_organizations(id,owning_account_id,name) VALUES(o,a,'Synthetic NH compatibility');
 FOR i IN 1..12 LOOP
  c:=gen_random_uuid();pa:=gen_random_uuid();provider:=CASE WHEN i=1 THEN 'paypal' ELSE 'nmi' END;state:=CASE WHEN i<=8 THEN 'connected' ELSE 'degraded' END;
  INSERT INTO public.commerce_provider_connections(id,account_id,organization_id,provider,display_name,environment,status,external_account_id,metadata)
  VALUES(c,a,o,provider,'Synthetic legacy '||i,'production',state,'full-schema-legacy-'||i,jsonb_build_object('test_legacy',true,'config',jsonb_build_object('auto_import',false,'configured_import_floor','2026-01-01')));
  INSERT INTO public.commerce_provider_accounts(id,organization_id,connection_id,provider_account_external_id,provider_account_label,status)
  VALUES(pa,o,c,'full-schema-legacy-'||i,'Synthetic legacy '||i,'active');
  INSERT INTO public.commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id)
  VALUES(provider,'full-schema-legacy-'||i,a,o,c,pa);
 END LOOP;
 INSERT INTO public.payment_transactions(platform,account_id,transaction_id,event_type,amount,currency,workspace_id)
 VALUES('paypal','synthetic-legacy','unchanged-legacy-financial-event','payment',25,'USD','synthetic-legacy');
 INSERT INTO payment_test.legacy_before SELECT jsonb_build_object(
 'connections',(SELECT jsonb_agg(to_jsonb(conn_row) ORDER BY id) FROM public.commerce_provider_connections conn_row WHERE organization_id=o),
 'accounts',(SELECT jsonb_agg(to_jsonb(account_row) ORDER BY id) FROM public.commerce_provider_accounts account_row WHERE organization_id=o),
 'bindings',(SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM public.commerce_provider_account_bindings b WHERE organization_id=o),
 'financial',(SELECT jsonb_agg(jsonb_build_array(platform,account_id,transaction_id,event_type,amount,currency,workspace_id)) FROM public.payment_transactions WHERE transaction_id='unchanged-legacy-financial-event'));
END $$;
