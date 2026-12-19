-- Reviewed-installation artifact only. Never run automatically on deployment.
-- Reuses existing tenancy/override/audit tables; creates no table or role.
begin;
create function public.ws001_set_order_financial_reader(
 p_actor uuid,p_identity text,p_correlation text,p_account uuid,p_org uuid,p_membership uuid,
 p_operation text,p_operation_id uuid,p_expected_state jsonb,p_reason text
) returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='5s' as $$
declare
 v_m public.tracekit_memberships%rowtype; v_role text; v_user uuid;
 v_before jsonb; v_after jsonb; v_request jsonb; v_prior public.tracekit_audit_events%rowtype;
 v_override uuid; v_audit uuid; v_count integer; v_changed boolean := false;
 v_marker text := 'ws001:order-financial-reader:';
begin
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'Read committed required' using errcode='25001';
 end if;
 if p_operation is null or p_operation not in ('inspect','grant','revoke') or p_actor is null or p_account is null or p_org is null or p_membership is null or p_identity is null or length(p_identity)=0 then
  raise exception 'Resource unavailable' using errcode='42501'; end if;
 -- Lock order: operation advisory key (mutations), target account, organization,
 -- target membership, override table gate, authorization/user/role shared rows.
 -- Existing guarded client-role/cost-manager writers lock target before override DML.
 if p_operation_id is not null then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ws001:financial-reader:'||p_operation_id::text,0));
 end if;
 if p_operation<>'inspect' then
  if p_operation_id is null or p_expected_state is null or jsonb_typeof(p_expected_state)<>'array' or p_reason is null or length(trim(p_reason)) not between 1 and 300 or p_correlation is null or length(p_correlation) not between 1 and 200 then
   raise exception 'Invalid request' using errcode='22023'; end if;
 elsif p_expected_state is not null or p_reason is not null then
  raise exception 'Invalid inspection' using errcode='22023';
 end if;
 perform 1 from public.tracekit_accounts a where a.id=p_account and a.account_type='client' and a.status='active' for no key update;
 if not found then raise exception 'Resource unavailable' using errcode='42501'; end if;
 perform 1 from public.tracekit_organizations o where o.id=p_org and o.owning_account_id=p_account and o.status='active' for no key update;
 if not found then raise exception 'Resource unavailable' using errcode='42501'; end if;
 select m.* into v_m from public.tracekit_memberships m where m.id=p_membership and m.organization_id=p_org and (m.account_id is null or m.account_id=p_account) for no key update;
 if not found then raise exception 'Resource unavailable' using errcode='42501'; end if;
 -- NO KEY UPDATE permits foreign-key KEY SHARE checks to complete before this
 -- table gate. FOR UPDATE here would create an FK/table-lock inversion.
 -- Covers absent-row deny insertion and legacy direct override DML as well as this RPC.
 -- Bounded administrative serialization, not a lock on orders/cost rules/provider data.
 lock table public.tracekit_permission_overrides in share row exclusive mode;
 perform 1 from public.tracekit_memberships m
 join public.tracekit_users u on u.id=m.user_id
 join public.tracekit_accounts a on a.id=m.account_id
 join public.tracekit_roles r on r.id=m.role_id
 where u.id=p_actor and u.workos_user_id=p_identity and u.status='active'
 and m.status='active' and m.organization_id is null
 and m.effective_from<=clock_timestamp() and (m.effective_until is null or m.effective_until>clock_timestamp())
 and a.account_type='platform' and a.status='active' and r.role_key in ('platform-owner','platform-admin')
 and not exists(select 1 from public.tracekit_permission_overrides d where d.membership_id=m.id and d.effect='deny' and d.capability in ('admin.manage_tenants','users.manage_permissions'))
 for share of m,u,a,r;
 if not found then raise exception 'Resource unavailable' using errcode='42501'; end if;
 -- Reuse the accepted persisted authority assertion, supplemented above by fresh clock checks.
 perform public.ws021_assert_admin(p_actor,p_identity,'users.manage_permissions');
 select r.role_key,u.id into v_role,v_user from public.tracekit_roles r join public.tracekit_users u on u.id=v_m.user_id where r.id=v_m.role_id and u.status='active' for share of r,u;
 if v_role is distinct from 'client-read-only' or v_m.status<>'active' or v_m.effective_from>clock_timestamp() or (v_m.effective_until is not null and v_m.effective_until<=clock_timestamp()) then
  raise exception 'Resource unavailable' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'effect',o.effect,'organizationId',o.organization_id,'resourceType',o.resource_type,'resourceId',o.resource_id,'managed',(left(o.reason,length(v_marker))=v_marker and ((p_operation='grant' and v_changed and o.id=v_override and o.reason=v_marker||p_operation_id::text) or (select count(*) from public.tracekit_audit_events c
 where c.action='orders.financial_reader.changed' and c.target_id=o.membership_id::text
 and c.account_id=p_account and c.organization_id=p_org and o.organization_id=p_org
 and c.actor_user_id=o.created_by_user_id and c.metadata->>'overrideId'=o.id::text
 and c.metadata->'request'->>'operation'='grant'
 and c.correlation_id='ws001:financial-reader:'||substr(o.reason,length(v_marker)+1))=1))) order by o.id),'[]'::jsonb)
 into v_before from public.tracekit_permission_overrides o where o.membership_id=p_membership and o.capability='orders.view_financials';
 if p_operation='inspect' then
  if p_operation_id is not null then
   select count(*) into v_count from public.tracekit_audit_events a where a.correlation_id='ws001:financial-reader:'||p_operation_id::text;
   if v_count>1 then raise exception 'Ambiguous operation custody' using errcode='23505'; end if;
   select a.* into v_prior from public.tracekit_audit_events a where a.correlation_id='ws001:financial-reader:'||p_operation_id::text;
   if found and (v_prior.action is distinct from 'orders.financial_reader.changed' or v_prior.actor_user_id is distinct from p_actor or v_prior.authenticated_identity_id is distinct from p_identity or v_prior.account_id is distinct from p_account or v_prior.organization_id is distinct from p_org or v_prior.target_id is distinct from p_membership::text or jsonb_typeof(v_prior.metadata->'request') is distinct from 'object' or jsonb_typeof(v_prior.metadata->'before') is distinct from 'array' or jsonb_typeof(v_prior.metadata->'after') is distinct from 'array') then
    raise exception 'Resource unavailable' using errcode='42501'; end if;
  end if;
  return jsonb_build_object('ok',true,'accountId',p_account,'organizationId',p_org,'membershipId',p_membership,'capability','orders.view_financials','state',v_before,'operationReceipt',case when v_prior.id is null then null else jsonb_build_object('auditId',v_prior.id,'operationId',p_operation_id,'after',v_prior.metadata->'after','request',v_prior.metadata->'request') end,'grantBlocked',exists(select 1 from public.tracekit_permission_overrides d where d.membership_id=p_membership and d.effect='deny' and d.capability in ('orders.view_financials','financials.view','orders.view','product_costs.view')));
 end if;
 v_request:=jsonb_build_object('actor',p_actor,'identity',p_identity,'account',p_account,'organization',p_org,'membership',p_membership,'operation',p_operation,'expectedState',p_expected_state,'reason',trim(p_reason));
 select count(*) into v_count from public.tracekit_audit_events a where a.correlation_id='ws001:financial-reader:'||p_operation_id::text;
 if v_count>1 then raise exception 'Ambiguous operation custody' using errcode='23505'; end if;
 select a.* into v_prior from public.tracekit_audit_events a where a.correlation_id='ws001:financial-reader:'||p_operation_id::text;
 if found then
  if v_prior.action<>'orders.financial_reader.changed' or v_prior.metadata->'request' is distinct from v_request then
   raise exception 'Operation identity conflict' using errcode='23505'; end if;
  return jsonb_build_object('ok',true,'operationId',p_operation_id,'auditId',v_prior.id,'replayed',true,'changed',false,'affectedRows',0,'before',v_prior.metadata->'before','after',v_prior.metadata->'after','currentState',v_before);
 end if;
 if v_before is distinct from p_expected_state then raise exception 'Permission state changed; inspect before another decision' using errcode='PT409'; end if;
 if p_operation='grant' and exists(select 1 from public.tracekit_permission_overrides d where d.membership_id=p_membership and d.effect='deny' and d.capability in ('orders.view_financials','financials.view','orders.view','product_costs.view')) then
  raise exception 'Existing denial requires separate reconciliation' using errcode='42501'; end if;
 -- Refuse to adopt foreign/legacy/resource grants or ambiguous duplicates.
 select count(*),min(o.id::text)::uuid into v_count,v_override from public.tracekit_permission_overrides o where o.membership_id=p_membership and o.capability='orders.view_financials' and o.effect='allow';
 if v_count>1 or exists(select 1 from public.tracekit_permission_overrides o where o.membership_id=p_membership and o.capability='orders.view_financials' and o.effect='allow' and (o.organization_id is distinct from p_org or o.resource_type is not null or o.resource_id is not null or left(o.reason,length(v_marker))<>v_marker or not ((select count(*) from public.tracekit_audit_events c
 where c.action='orders.financial_reader.changed' and c.target_id=o.membership_id::text
 and c.account_id=p_account and c.organization_id=p_org and o.organization_id=p_org
 and c.actor_user_id=o.created_by_user_id and c.metadata->>'overrideId'=o.id::text
 and c.metadata->'request'->>'operation'='grant'
 and c.correlation_id='ws001:financial-reader:'||substr(o.reason,length(v_marker)+1))=1))) then
  raise exception 'Existing grant is outside this workflow' using errcode='42501'; end if;
 if p_operation='grant' and v_count=0 then
  insert into public.tracekit_permission_overrides(membership_id,organization_id,capability,effect,created_by_user_id,reason)
  values(p_membership,p_org,'orders.view_financials','allow',p_actor,v_marker||p_operation_id::text) returning id into v_override;
  get diagnostics v_count=row_count; if v_count<>1 then raise exception 'Mutation not acknowledged' using errcode='P0001'; end if; v_changed:=true;
 elsif p_operation='revoke' and v_count=1 then
  delete from public.tracekit_permission_overrides o where o.id=v_override and o.membership_id=p_membership and o.organization_id=p_org and o.capability='orders.view_financials' and o.effect='allow' and o.resource_type is null and o.resource_id is null and left(o.reason,length(v_marker))=v_marker;
  get diagnostics v_count=row_count; if v_count<>1 then raise exception 'Mutation not acknowledged' using errcode='P0001'; end if; v_changed:=true;
 end if;
 -- Expiry can elapse while waiting for locks; use real time immediately before audit/commit.
 if v_m.effective_until is not null and v_m.effective_until<=clock_timestamp() then raise exception 'Resource unavailable' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'effect',o.effect,'organizationId',o.organization_id,'resourceType',o.resource_type,'resourceId',o.resource_id,'managed',(left(o.reason,length(v_marker))=v_marker and ((p_operation='grant' and v_changed and o.id=v_override and o.reason=v_marker||p_operation_id::text) or (select count(*) from public.tracekit_audit_events c
 where c.action='orders.financial_reader.changed' and c.target_id=o.membership_id::text
 and c.account_id=p_account and c.organization_id=p_org and o.organization_id=p_org
 and c.actor_user_id=o.created_by_user_id and c.metadata->>'overrideId'=o.id::text
 and c.metadata->'request'->>'operation'='grant'
 and c.correlation_id='ws001:financial-reader:'||substr(o.reason,length(v_marker)+1))=1))) order by o.id),'[]'::jsonb)
 into v_after from public.tracekit_permission_overrides o where o.membership_id=p_membership and o.capability='orders.view_financials';
 insert into public.tracekit_audit_events(actor_user_id,authenticated_identity_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
 values(p_actor,p_identity,p_account,p_org,'orders.financial_reader.changed','membership',p_membership::text,'success','users.manage_permissions','ws001:financial-reader:'||p_operation_id::text,jsonb_build_object('request',v_request,'before',v_before,'after',v_after,'changed',v_changed,'overrideId',v_override,'requestCorrelation',p_correlation)) returning id into v_audit;
 get diagnostics v_count=row_count; if v_count<>1 then raise exception 'Audit not acknowledged' using errcode='P0001'; end if;
 if (v_m.effective_until is not null and v_m.effective_until<=clock_timestamp()) or not exists (
  select 1 from public.tracekit_memberships m join public.tracekit_users u on u.id=m.user_id join public.tracekit_accounts a on a.id=m.account_id join public.tracekit_roles r on r.id=m.role_id
  where u.id=p_actor and u.workos_user_id=p_identity and u.status='active' and m.status='active' and m.organization_id is null and m.effective_from<=clock_timestamp() and (m.effective_until is null or m.effective_until>clock_timestamp()) and a.status='active' and a.account_type='platform' and r.role_key in ('platform-owner','platform-admin')
 ) then raise exception 'Authorization expired before acknowledgment' using errcode='42501'; end if;
 return jsonb_build_object('ok',true,'operationId',p_operation_id,'auditId',v_audit,'replayed',false,'changed',v_changed,'affectedRows',case when v_changed then 1 else 0 end,'before',v_before,'after',v_after,'currentState',v_after);
exception when deadlock_detected or serialization_failure or lock_not_available then
 -- Abort the entire RPC; do not expose transaction-retry SQLSTATEs to the gateway.
 raise exception 'Administrative lock conflict; inspect before another decision' using errcode='PT409';
end $$;
revoke all on function public.ws001_set_order_financial_reader(uuid,text,text,uuid,uuid,uuid,text,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.ws001_set_order_financial_reader(uuid,text,text,uuid,uuid,uuid,text,uuid,jsonb,text) to service_role;
commit;
