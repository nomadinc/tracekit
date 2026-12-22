-- Safe diagnostic only, not permission to retry a mutation.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SELECT jsonb_build_object('utc',clock_timestamp(),'current_user',current_user,'session_user',session_user,
 'migrations',(SELECT coalesce(jsonb_agg(jsonb_build_object('version',version,'name',name,'source_sha256',encode(sha256(convert_to(array_to_string(statements,E'\n'),'UTF8')),'hex')) ORDER BY version),'[]'::jsonb) FROM supabase_migrations.schema_migrations WHERE version IN('20261222122632','20261222144054','20261222154713','20261222163418','20261222170849')),
 'functions',(SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'source_sha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'config',p.proconfig,'acl',p.proacl) ORDER BY p.oid::regprocedure::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'payment_%'),
 'scoped_columns',(SELECT jsonb_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='payment_transactions' AND column_name IN('organization_id','connection_id','provider_account_id','business_context_id','source_event_id','financial_fingerprint','evidence_id','qualification')),
 'shared_connections',(SELECT count(*) FROM commerce_provider_connections WHERE metadata->>'payment_onboarding_version'='1'));
ROLLBACK;
-- No matching ledger after connection loss: confirm catalogs and classify ABORTED.
-- Complete hash-matching selected ledger+catalog: classify COMMITTED, capture receipt.
-- Partial/mismatched ledger, function/ACL or unexpected source state: DRIFT/BLOCKED.
-- Preserve original UNKNOWN/attempt evidence. Never retry, change SQL or down-migrate.
