\set ON_ERROR_STOP on
-- NOT EXECUTED. Only an expressly authorized disposable PostgreSQL database.
-- Prerequisite: actual TraceKit schema, reviewed install-review.sql, synthetic
-- customer A/B and platform-owner fixtures. No fixture creation is included.
-- Required psql variables: actor_a, identity_a, membership_a, organization_a,
-- actor_b, identity_b, membership_b, organization_b, product_a, platform_a.
-- Both customers must start client-read-only without cost-management overrides.
-- Operator has SET ROLE service_role on this disposable database only.
select current_database() = 'ws021_product_cost_acceptance' as allowed_database \gset
\if :allowed_database
\else
 \echo 'REFUSED: database must be the reserved disposable acceptance database.'
 \quit 1
\endif
begin;
set local role service_role;
select set_config('ws021.actor_a', :'actor_a', true),set_config('ws021.identity_a', :'identity_a',true),set_config('ws021.membership_a', :'membership_a',true),set_config('ws021.organization_a', :'organization_a',true),set_config('ws021.actor_b', :'actor_b',true),set_config('ws021.identity_b', :'identity_b',true),set_config('ws021.membership_b', :'membership_b',true),set_config('ws021.organization_b', :'organization_b',true),set_config('ws021.product_a', :'product_a',true),set_config('ws021.platform_a', :'platform_a',true);
do $$
declare
 a uuid:=current_setting('ws021.actor_a')::uuid; ai text:=current_setting('ws021.identity_a'); am uuid:=current_setting('ws021.membership_a')::uuid; ao uuid:=current_setting('ws021.organization_a')::uuid;
 b uuid:=current_setting('ws021.actor_b')::uuid; bi text:=current_setting('ws021.identity_b'); bm uuid:=current_setting('ws021.membership_b')::uuid; bo uuid:=current_setting('ws021.organization_b')::uuid;
 r jsonb; count_before bigint; audit_before bigint;
begin
 if ao=bo or a=b then raise exception 'Fixtures must be distinct'; end if;
 if has_function_privilege('anon','public.tracekit_product_costs_v1(text,uuid,text,uuid,uuid,jsonb,text)','EXECUTE') or has_function_privilege('authenticated','public.tracekit_product_costs_v1(text,uuid,text,uuid,uuid,jsonb,text)','EXECUTE') then raise exception 'Public RPC authority'; end if;
 r:=public.tracekit_product_costs_v1('read',a,ai,am,ao,'[]','synthetic-read');
 if r->>'organizationId'<>ao::text or r->>'ok'<>'true' then raise exception 'Read failed'; end if;
 begin
  perform public.tracekit_product_costs_v1('read',a,ai,am,bo,'[]','synthetic-foreign');
  raise exception 'Foreign tenant accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.tracekit_product_costs_v1('save',a,ai,am,ao,'[{}]','synthetic-unauthorized');
  raise exception 'Readonly write accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.tracekit_product_costs_v1('read',a,'wrong-subject',am,ao,'[]','synthetic-identity');
  raise exception 'Wrong identity accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.tracekit_product_costs_v1('other',a,ai,am,ao,'[]','synthetic-operation');
  raise exception 'Unknown operation accepted';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
-- Further mandatory native cases before approval:
-- 1. Use ws021_set_product_cost_manager through the actual guarded admin handler
--    with the synthetic platform owner; verify exactly one scoped allow + audit.
-- 2. Save package quantities 1/3/5 and explicit package cost 0; reload and edit.
-- 3. Reject missing cost, negative/NaN/Infinity cost, invalid currency/quantity.
-- 4. Same SKU/title in A and B: independently priced; no foreign-ID edit/delete.
-- 5. Multirow import with a failing last row: zero rules or audits committed.
-- 6. Preview: no rule/audit writes. Duplicate imports: one rule per matching key.
-- 7. Audit failure: rule mutation rolls back. Lost response: reconcile read-only;
--    do not retry the mutation automatically.
-- 8. Deny overrides, inactive/expired membership, disabled user/org/account.
-- 9. Grant/revoke management preserves role and all unrelated permissions.
-- 10. Native schema/ACL/default-privilege review and SECURITY INVOKER ownership.
-- This partial runnable suite is NOT full database acceptance.
