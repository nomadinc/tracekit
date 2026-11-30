BEGIN;
DO $guard$
BEGIN
  IF pg_get_functiondef('public.tracekit_product_costs_v1(text,uuid,text,uuid,uuid,jsonb,text)'::regprocedure)
     IS DISTINCT FROM $rpc_preimage$CREATE OR REPLACE FUNCTION public.tracekit_product_costs_v1(p_operation text, p_actor uuid, p_identity text, p_membership uuid, p_organization uuid, p_rows jsonb, p_correlation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_m public.tracekit_memberships%rowtype; v_role_key text; v_capability text;
 v_row_data jsonb; v_existing_id bigint; v_requested_id bigint; v_qty integer; v_cost numeric; v_shipping numeric;
 v_provider text; v_product text; v_sku_value text; v_kind text; v_currency_value text;
 v_active_value boolean; v_fallback boolean; v_products jsonb; v_rules jsonb;
 v_inserted integer:=0; v_updated integer:=0; v_affected integer;
begin
 if p_operation is null or p_operation not in ('read','save','delete','preview','import') then raise exception 'Unavailable' using errcode='42501'; end if;
 v_capability:=case when p_operation='read' then 'product_costs.view' else 'product_costs.manage' end;
 select membership_row.* into v_m from public.tracekit_memberships as membership_row
 where membership_row.id=p_membership and membership_row.user_id=p_actor and membership_row.organization_id=p_organization and membership_row.status='active'
 and membership_row.effective_from<=now() and (membership_row.effective_until is null or membership_row.effective_until>now()) for share;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 select r.role_key into v_role_key from public.tracekit_roles r where r.id=v_m.role_id;
 if not exists(select 1 from public.tracekit_users u where u.id=p_actor and u.workos_user_id=p_identity and u.status='active')
 or not exists(select 1 from public.tracekit_organizations o join public.tracekit_accounts a on a.id=o.owning_account_id where o.id=p_organization and o.status='active' and a.status='active' and (v_m.account_id is null or v_m.account_id=a.id))
 or exists(select 1 from public.tracekit_permission_overrides o where o.membership_id=v_m.id and o.capability=v_capability and o.effect='deny' and (o.organization_id is null or o.organization_id=p_organization))
 or not (
  (p_operation='read' and v_role_key in ('organization-owner','organization-admin','client-read-only'))
  or exists(select 1 from public.tracekit_permission_overrides o where o.membership_id=v_m.id and o.capability=v_capability and o.effect='allow' and o.organization_id=p_organization and o.resource_type is null and o.resource_id is null)
 ) then raise exception 'Unavailable' using errcode='42501'; end if;
 if p_operation='read' then
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'platform',c.provider,'external_product_id',p.provider_product_id,'sku',p.metadata->>'sku','name',p.title,'currency',p.currency,'resolved',p.mapping_status='mapped')),'[]'::jsonb)
  into v_products from public.commerce_provider_products p join public.commerce_provider_connections c on c.id=p.connection_id and c.organization_id=p.organization_id
  where p.organization_id=p_organization;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) into v_rules from public.tracekit_product_cost_rules r where r.organization_id=p_organization;
  return jsonb_build_object('ok',true,'organizationId',p_organization,'products',v_products,'rules',v_rules);
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 or (p_operation in ('save','delete') and jsonb_array_length(p_rows)<>1) then raise exception 'Invalid input'; end if;
 -- Serializes import matching/creation within one tenant; all rows and audit roll back together.
 perform pg_advisory_xact_lock(hashtextextended('product-costs:'||p_organization::text,0));
 for v_row_data in select entry.value from jsonb_array_elements(p_rows) as entry(value) loop
  if jsonb_typeof(v_row_data) is distinct from 'object' then raise exception 'Invalid row'; end if;
  v_requested_id:=nullif(v_row_data->>'id','')::bigint;
  if p_operation='delete' then
   delete from public.tracekit_product_cost_rules as rule where rule.id=v_requested_id and rule.organization_id=p_organization;
   get diagnostics v_affected=row_count;
   if v_affected<>1 then raise exception 'Unavailable' using errcode='42501'; end if;
   continue;
  end if;
  v_provider:=nullif(trim(v_row_data->>'platform'),''); v_product:=nullif(trim(v_row_data->>'product_name'),''); v_sku_value:=nullif(trim(v_row_data->>'sku'),'');
  v_kind:=coalesce(nullif(v_row_data->>'product_type',''),'physical'); v_qty:=coalesce(nullif(v_row_data->>'package_quantity','')::integer,1);
  -- Missing cost is invalid, never silently zero. Explicit zero remains valid.
  v_cost:=nullif(v_row_data->>'package_cost','')::numeric; v_shipping:=coalesce(nullif(v_row_data->>'shipping_cost','')::numeric,0);
  v_currency_value:=coalesce(nullif(v_row_data->>'currency',''),'USD');
  v_active_value:=coalesce(nullif(v_row_data->>'is_active','')::boolean,true); v_fallback:=coalesce(nullif(v_row_data->>'allow_unit_fallback','')::boolean,false);
  if v_provider is null or (v_product is null and v_sku_value is null) or v_qty<=0 or v_cost is null or v_cost<0 or v_cost>='Infinity'::numeric or v_shipping<0 or v_shipping>='Infinity'::numeric
   or v_currency_value!~'^[A-Z]{3}$' or v_kind not in ('physical','digital','service','warranty','shipping','upsell','order_bump') then raise exception 'Invalid row'; end if;
  -- Matching input must refer to a real product observed inside this organization.
  if not exists(select 1 from public.commerce_provider_products p join public.commerce_provider_connections c on c.id=p.connection_id and c.organization_id=p.organization_id
   where p.organization_id=p_organization and c.provider=v_provider and ((v_sku_value is not null and p.metadata->>'sku'=v_sku_value) or (v_product is not null and p.title=v_product))) then raise exception 'Unavailable' using errcode='42501'; end if;
  v_existing_id:=null;
  if v_requested_id is not null then
   select rule.id into v_existing_id from public.tracekit_product_cost_rules as rule where rule.organization_id=p_organization and rule.id=v_requested_id for update;
   if not found then raise exception 'Unavailable' using errcode='42501'; end if;
  else
   select rule.id into v_existing_id from public.tracekit_product_cost_rules as rule where rule.organization_id=p_organization and rule.platform=v_provider and rule.product_name is not distinct from v_product and rule.sku is not distinct from v_sku_value and rule.package_quantity=v_qty for update;
  end if;
  if v_existing_id is null then v_inserted:=v_inserted+1; else v_updated:=v_updated+1; end if;
  if p_operation='preview' then continue; end if;
  if v_existing_id is null then
   insert into public.tracekit_product_cost_rules(organization_id,platform,product_name,sku,product_type,package_quantity,package_cost,shipping_cost,allow_unit_fallback,currency,is_active)
   values(p_organization,v_provider,v_product,v_sku_value,v_kind,v_qty,v_cost,v_shipping,v_fallback,v_currency_value,v_active_value);
  else
   update public.tracekit_product_cost_rules as rule set platform=v_provider,product_name=v_product,sku=v_sku_value,product_type=v_kind,package_quantity=v_qty,package_cost=v_cost,shipping_cost=v_shipping,allow_unit_fallback=v_fallback,currency=v_currency_value,is_active=v_active_value,updated_at=now()
   where rule.organization_id=p_organization and rule.id=v_existing_id;
  end if;
 end loop;
 if p_operation<>'preview' then
  insert into public.tracekit_audit_events(actor_user_id,authenticated_identity_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
  select p_actor,p_identity,o.owning_account_id,p_organization,'product_costs.'||p_operation,'organization',p_organization::text,'success',v_capability,p_correlation,jsonb_build_object('rows',jsonb_array_length(p_rows)) from public.tracekit_organizations o where o.id=p_organization;
 end if;
 return jsonb_build_object('ok',true,'organizationId',p_organization,'total_rows',jsonb_array_length(p_rows),'new_rules',v_inserted,'updates',v_updated,'inserted',v_inserted,'updated',v_updated);
end $function$
$rpc_preimage$ THEN
    RAISE EXCEPTION 'Product Costs RPC preimage changed';
  END IF;
END;
$guard$;
ALTER TABLE public.tracekit_product_cost_rules ADD COLUMN shipping_basis text
  CHECK (shipping_basis IS NULL OR shipping_basis = 'per_order');
CREATE OR REPLACE FUNCTION public.tracekit_product_costs_v1(p_operation text, p_actor uuid, p_identity text, p_membership uuid, p_organization uuid, p_rows jsonb, p_correlation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_m public.tracekit_memberships%rowtype; v_role_key text; v_capability text;
 v_row_data jsonb; v_existing_id bigint; v_requested_id bigint; v_qty integer; v_cost numeric; v_shipping numeric; v_shipping_basis text;
 v_provider text; v_product text; v_sku_value text; v_kind text; v_currency_value text;
 v_active_value boolean; v_fallback boolean; v_products jsonb; v_rules jsonb;
 v_inserted integer:=0; v_updated integer:=0; v_affected integer;
begin
 if p_operation is null or p_operation not in ('read','save','delete','preview','import') then raise exception 'Unavailable' using errcode='42501'; end if;
 v_capability:=case when p_operation='read' then 'product_costs.view' else 'product_costs.manage' end;
 select membership_row.* into v_m from public.tracekit_memberships as membership_row
 where membership_row.id=p_membership and membership_row.user_id=p_actor and membership_row.organization_id=p_organization and membership_row.status='active'
 and membership_row.effective_from<=now() and (membership_row.effective_until is null or membership_row.effective_until>now()) for share;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 select r.role_key into v_role_key from public.tracekit_roles r where r.id=v_m.role_id;
 if not exists(select 1 from public.tracekit_users u where u.id=p_actor and u.workos_user_id=p_identity and u.status='active')
 or not exists(select 1 from public.tracekit_organizations o join public.tracekit_accounts a on a.id=o.owning_account_id where o.id=p_organization and o.status='active' and a.status='active' and (v_m.account_id is null or v_m.account_id=a.id))
 or exists(select 1 from public.tracekit_permission_overrides o where o.membership_id=v_m.id and o.capability=v_capability and o.effect='deny' and (o.organization_id is null or o.organization_id=p_organization))
 or not (
  (p_operation='read' and v_role_key in ('organization-owner','organization-admin','client-read-only'))
  or exists(select 1 from public.tracekit_permission_overrides o where o.membership_id=v_m.id and o.capability=v_capability and o.effect='allow' and o.organization_id=p_organization and o.resource_type is null and o.resource_id is null)
 ) then raise exception 'Unavailable' using errcode='42501'; end if;
 if p_operation='read' then
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'platform',c.provider,'external_product_id',p.provider_product_id,'sku',p.metadata->>'sku','name',p.title,'currency',p.currency,'resolved',p.mapping_status='mapped')),'[]'::jsonb)
  into v_products from public.commerce_provider_products p join public.commerce_provider_connections c on c.id=p.connection_id and c.organization_id=p.organization_id
  where p.organization_id=p_organization;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) into v_rules from public.tracekit_product_cost_rules r where r.organization_id=p_organization;
  return jsonb_build_object('ok',true,'organizationId',p_organization,'products',v_products,'rules',v_rules);
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 or (p_operation in ('save','delete') and jsonb_array_length(p_rows)<>1) then raise exception 'Invalid input'; end if;
 -- Serializes import matching/creation within one tenant; all rows and audit roll back together.
 perform pg_advisory_xact_lock(hashtextextended('product-costs:'||p_organization::text,0));
 for v_row_data in select entry.value from jsonb_array_elements(p_rows) as entry(value) loop
  if jsonb_typeof(v_row_data) is distinct from 'object' then raise exception 'Invalid row'; end if;
  v_requested_id:=nullif(v_row_data->>'id','')::bigint;
  if p_operation='delete' then
   delete from public.tracekit_product_cost_rules as rule where rule.id=v_requested_id and rule.organization_id=p_organization;
   get diagnostics v_affected=row_count;
   if v_affected<>1 then raise exception 'Unavailable' using errcode='42501'; end if;
   continue;
  end if;
  v_provider:=nullif(trim(v_row_data->>'platform'),''); v_product:=nullif(trim(v_row_data->>'product_name'),''); v_sku_value:=nullif(trim(v_row_data->>'sku'),'');
  v_kind:=coalesce(nullif(v_row_data->>'product_type',''),'physical'); v_qty:=coalesce(nullif(v_row_data->>'package_quantity','')::integer,1);
  -- Missing cost is invalid, never silently zero. Explicit zero remains valid.
  v_cost:=nullif(v_row_data->>'package_cost','')::numeric; v_shipping:=coalesce(nullif(v_row_data->>'shipping_cost','')::numeric,0);
  v_shipping_basis:=nullif(v_row_data->>'shipping_basis','');
  if v_shipping_basis is not null and (v_shipping_basis <> 'per_order' or nullif(v_row_data->>'shipping_cost','') is null) then
   raise exception 'Invalid shipping configuration';
  end if;
  v_currency_value:=coalesce(nullif(v_row_data->>'currency',''),'USD');
  v_active_value:=coalesce(nullif(v_row_data->>'is_active','')::boolean,true); v_fallback:=coalesce(nullif(v_row_data->>'allow_unit_fallback','')::boolean,false);
  if v_provider is null or (v_product is null and v_sku_value is null) or v_qty<=0 or v_cost is null or v_cost<0 or v_cost>='Infinity'::numeric or v_shipping<0 or v_shipping>='Infinity'::numeric
   or v_currency_value!~'^[A-Z]{3}$' or v_kind not in ('physical','digital','service','warranty','shipping','upsell','order_bump') then raise exception 'Invalid row'; end if;
  -- Matching input must refer to a real product observed inside this organization.
  if not exists(select 1 from public.commerce_provider_products p join public.commerce_provider_connections c on c.id=p.connection_id and c.organization_id=p.organization_id
   where p.organization_id=p_organization and c.provider=v_provider and ((v_sku_value is not null and p.metadata->>'sku'=v_sku_value) or (v_product is not null and p.title=v_product))) then raise exception 'Unavailable' using errcode='42501'; end if;
  v_existing_id:=null;
  if v_requested_id is not null then
   select rule.id into v_existing_id from public.tracekit_product_cost_rules as rule where rule.organization_id=p_organization and rule.id=v_requested_id for update;
   if not found then raise exception 'Unavailable' using errcode='42501'; end if;
  else
   select rule.id into v_existing_id from public.tracekit_product_cost_rules as rule where rule.organization_id=p_organization and rule.platform=v_provider and rule.product_name is not distinct from v_product and rule.sku is not distinct from v_sku_value and rule.package_quantity=v_qty for update;
  end if;
  if v_existing_id is null then v_inserted:=v_inserted+1; else v_updated:=v_updated+1; end if;
  if p_operation='preview' then continue; end if;
  if v_existing_id is null then
   insert into public.tracekit_product_cost_rules(organization_id,platform,product_name,sku,product_type,package_quantity,package_cost,shipping_cost,shipping_basis,allow_unit_fallback,currency,is_active)
   values(p_organization,v_provider,v_product,v_sku_value,v_kind,v_qty,v_cost,v_shipping,v_shipping_basis,v_fallback,v_currency_value,v_active_value);
  else
   update public.tracekit_product_cost_rules as rule set platform=v_provider,product_name=v_product,sku=v_sku_value,product_type=v_kind,package_quantity=v_qty,package_cost=v_cost,shipping_cost=v_shipping,
    shipping_basis=case when v_row_data ? 'shipping_basis' then v_shipping_basis
      when rule.shipping_cost is not distinct from v_shipping then rule.shipping_basis else null end,
    allow_unit_fallback=v_fallback,currency=v_currency_value,is_active=v_active_value,updated_at=now()
   where rule.organization_id=p_organization and rule.id=v_existing_id;
  end if;
 end loop;
 if p_operation<>'preview' then
  insert into public.tracekit_audit_events(actor_user_id,authenticated_identity_id,account_id,organization_id,action,target_type,target_id,result,permission_evaluated,correlation_id,metadata)
  select p_actor,p_identity,o.owning_account_id,p_organization,'product_costs.'||p_operation,'organization',p_organization::text,'success',v_capability,p_correlation,jsonb_build_object('rows',jsonb_array_length(p_rows)) from public.tracekit_organizations o where o.id=p_organization;
 end if;
 return jsonb_build_object('ok',true,'organizationId',p_organization,'total_rows',jsonb_array_length(p_rows),'new_rules',v_inserted,'updates',v_updated,'inserted',v_inserted,'updated',v_updated);
end $function$;
COMMIT;
