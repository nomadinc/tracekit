import assert from 'node:assert/strict';
import test from 'node:test';
import {createScopedCoreProxy} from '../lib/identity/scoped-core-runtime';
import {projectExplorerCustomerRead} from '../lib/identity/explorer-customer-projection';
import {withExplorerReadMode} from '../lib/identity/explorer-read-scope';
import {ProductionOrderRepository} from '../lib/orders/production-repository';
function session(){return {user:{id:'u',status:'active'},membership:{id:'m',userId:'u',status:'active',role:'client-read-only',organizationId:'client-a'},activeOrganization:{id:'client-a'},availableOrganizations:[{id:'client-a'}],activeBusinessContextId:'context-a',accessibleBusinessContexts:[{id:'context-a',organizationId:'client-a'},{id:'context-b',organizationId:'client-a'}],effectivePermissions:['organizations.view','customers.view','orders.view','financials.view','product_costs.view']} as any;}
function envelope(){return {ok:true,organization_id:'client-a',workspace_id:'context-a',business_context_id:'context-a',customer:{id:'p',organization_id:'client-a',workspace_id:'context-a'},orders:[{organization_id:'client-a',workspace_id:'context-a',business_context_id:'context-a',platform_order_id:'order',amount:'19.50',currency:'USD'}],enrichment:{journeys:{state:'unavailable'},commissions:{state:'unavailable',secret:'not metadata'}}};}
function gateway(identity=session(),body=envelope()){const calls:string[]=[];return {calls,...createScopedCoreProxy({resolveSession:async()=>({kind:'authenticated',session:identity}),apiBaseUrl:()=> 'https://core.test',adminSecret:()=> 'local-test',fetch:async(input)=>{calls.push(String(input));return Response.json(body)}})};}
test('Explorer derives exact org/context, retains pagination/filtering and masks detail money',async()=>{
 const g=gateway();const result=await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?organization_id=client-a&business_context_id=context-a&workspace_id=context-a&limit=7&cursor=page&search=Customer','customers.view',projectExplorerCustomerRead);assert.equal(result.status,200);const u=new URL(g.calls[0]);for(const [k,v] of Object.entries({organization_id:'client-a',business_context_id:'context-a',workspace_id:'context-a',limit:'7',cursor:'page',search:'Customer'}))assert.equal(u.searchParams.get(k),v);
 assert.equal((result.body as any).orders[0].amount,undefined);assert.deepEqual((result.body as any).enrichment.commissions,{state:'unavailable'});
});
test('foreign, nonselected, repeated and mismatched hints never reach Core',async()=>{
 for(const hints of ['organization_id=other','workspace_id=foreign','business_context_id=context-b','contextId=foreign','organization_id=client-a&workspace_id=client-a','business_context_id=context-a&workspace_id=client-a','workspace_id=context-a&workspace_id=foreign','actor_id=other']){const g=gateway();assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?'+hints,'customers.view')).status,404,hints);assert.equal(g.calls.length,0);}
 for(const identity of [{...session(),accessibleBusinessContexts:[]},{...session(),activeBusinessContextId:'foreign'},{...session(),membership:{...session().membership,status:'removed'}}]){const g=gateway(identity);assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers','customers.view')).status,404);assert.equal(g.calls.length,0);}
});
function legacyEnvelope(){return {...envelope(),scope_mode:'legacy_organization',workspace_id:'client-a',business_context_id:null,customer:{...envelope().customer,workspace_id:'client-a'},orders:[{...envelope().orders[0],platform_order_id:'103104',workspace_id:'client-a',business_context_id:null}]};}
test('authorized legacy hints retain explicit organization scope without inventing a context',async()=>{
 for(const hints of ['workspace_id=client-a','scope_mode=legacy_organization&organization_id=client-a&workspace_id=client-a']) {
  const g=gateway(session(),legacyEnvelope());const result=await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?'+hints,'customers.view',projectExplorerCustomerRead);assert.equal(result.status,200);const u=new URL(g.calls[0]);assert.equal(u.searchParams.get('organization_id'),'client-a');assert.equal(u.searchParams.get('workspace_id'),'client-a');assert.equal(u.searchParams.get('scope_mode'),'legacy_organization');assert.equal(u.searchParams.has('business_context_id'),false);assert.equal(u.searchParams.get('scope_membership_id'),'m');assert.equal(u.searchParams.get('scope_user_id'),'u');assert.equal((result.body as any).orders[0].business_context_id,null);assert.equal((result.body as any).orders[0].amount,undefined);
 }
 const old=gateway();assert.equal((await old.scopedCoreGet('/v1/events','https://ui.test/api/events?workspace_id=client-a','customers.view')).status,200);assert.equal(new URL(old.calls[0]).searchParams.get('workspace_id'),'client-a');
});
test('legacy requests require independent organization read authority, never one-context access',async()=>{
 for(const identity of [
  {...session(),membership:{...session().membership,organizationId:null}},
  {...session(),membership:{...session().membership,organizationId:'other'}},
  {...session(),effectivePermissions:['organizations.view']},
  {...session(),assurance:{impersonated:true}},
  {...session(),permissionOverrides:[{capability:'customers.view',effect:'deny',organizationId:'client-a',resourceType:null,resourceId:null}]},
  {...session(),permissionOverrides:[{capability:'customers.view',effect:'allow',organizationId:'client-a',resourceType:'business_context',resourceId:'context-a'}]},
 ]){const g=gateway(identity,legacyEnvelope());assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?workspace_id=client-a','customers.view')).status,404);assert.equal(g.calls.length,0);}
 for(const hints of ['scope_mode=legacy_organization&organization_id=other','scope_mode=legacy_organization&business_context_id=context-a','scope_mode=legacy_organization&workspace_id=context-a','workspace_id=client-a&scope_user_id=u','workspace_id=client-a&scope_membership_id=m','scope_mode=legacy_organization&scope_mode=business_context']){const g=gateway(session(),legacyEnvelope());assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?'+hints,'customers.view')).status,404);assert.equal(g.calls.length,0);}
 const noContext={...session(),activeBusinessContextId:null,accessibleBusinessContexts:[]};const g=gateway(noContext,legacyEnvelope());assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?workspace_id=client-a','customers.view')).status,200);
});
test('legacy returned drift fails closed; monetary projection and navigation scope remain intact',async()=>{
 for(const change of [{organization_id:'other'},{workspace_id:'context-a'},{business_context_id:'context-a'}]){const g=gateway(session(),{...legacyEnvelope(),orders:[{...legacyEnvelope().orders[0],...change}]});const response=await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?workspace_id=client-a','customers.view');assert.equal(response.status,503);}
 const badMode=gateway(session(),{...legacyEnvelope(),scope_mode:'business_context'});assert.equal((await badMode.scopedCoreGet('/v1/customers','https://ui.test/api/customers?workspace_id=client-a','customers.view')).status,503);
 const rich={...session(),effectivePermissions:[...session().effectivePermissions,'orders.view_financials']};const g=gateway(rich,legacyEnvelope());const result=await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?workspace_id=client-a','customers.view',projectExplorerCustomerRead);assert.equal((result.body as any).orders[0].amount,'19.50');
 assert.equal(withExplorerReadMode('/customers?v=1&customer_id=p','legacy_organization'),'/customers?v=1&customer_id=p&scope_mode=legacy_organization');assert.equal(withExplorerReadMode('/orders?v=1&order_id=103104','legacy_organization'),'/orders?v=1&order_id=103104&scope_mode=legacy_organization');
});
test('returned organization/context drift cannot be serialized',async()=>{
 for(const body of [legacyEnvelope(),{...envelope(),organization_id:'other'},{...envelope(),customer:{...envelope().customer,workspace_id:'context-b'}},{...envelope(),orders:[{...envelope().orders[0],business_context_id:'context-b'}]}]){const g=gateway(session(),body);assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers','customers.view')).status,503);}
});
test('order client validates returned scope and preserves unavailable monetary values',async()=>{
 const previous=globalThis.fetch;let foreign=false;globalThis.fetch=async()=>Response.json({...envelope(),customer:undefined,orders:[{order:{...envelope().orders[0],organization_id:foreign?'other':'client-a',amount:undefined,status:'paid'},customer:{id:'p'}}],next_offset:null});
 try{const r=new ProductionOrderRepository(),scope={authenticated:true,workspaceId:'context-a',organizationId:'client-a',businessContextId:'context-a',session:{}};assert.equal((await r.listOrders(scope,{}))[0].revenueAvailable,false);foreign=true;await assert.rejects(()=>r.listOrders(scope,{}),/scope unavailable/);}finally{globalThis.fetch=previous;}
});

test('production order client retains the legacy linked order and exact NULL context',async()=>{
 const previous=globalThis.fetch;const calls:string[]=[];globalThis.fetch=async input=>{calls.push(String(input));const body=legacyEnvelope();return Response.json(String(input).includes('/api/customer-orders')?{...body,customer:undefined,orders:body.orders.map(order=>({order,customer:{id:'p'}})),next_offset:null}:body)};
 try{const repo=new ProductionOrderRepository(),scope={authenticated:true,workspaceId:'client-a',organizationId:'client-a',businessContextId:'context-a',readMode:'legacy_organization' as const,session:{}};const orders=await repo.listOrders(scope,{customerId:'p'});assert.equal(orders[0].id,'103104');assert.equal((await repo.resolveOrder(scope,'103104'))?.businessContextId,null);assert.equal(new URL(calls[0],'https://ui.test').searchParams.get('scope_mode'),'legacy_organization');}finally{globalThis.fetch=previous;}
});
