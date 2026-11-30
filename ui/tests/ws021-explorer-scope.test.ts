import assert from 'node:assert/strict';
import test from 'node:test';
import {createScopedCoreProxy} from '../lib/identity/scoped-core-runtime';
import {projectExplorerCustomerRead} from '../lib/identity/explorer-customer-projection';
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
test('legacy organization hints alias only the verified current context; non-Explorer scope is unchanged',async()=>{
 const g=gateway();assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers?workspace_id=client-a','customers.view')).status,200);const u=new URL(g.calls[0]);assert.equal(u.searchParams.get('organization_id'),'client-a');assert.equal(u.searchParams.get('workspace_id'),'context-a');
 const old=gateway();assert.equal((await old.scopedCoreGet('/v1/events','https://ui.test/api/events?workspace_id=client-a','customers.view')).status,200);assert.equal(new URL(old.calls[0]).searchParams.get('workspace_id'),'client-a');
});
test('returned organization/context drift cannot be serialized',async()=>{
 for(const body of [{...envelope(),organization_id:'other'},{...envelope(),customer:{...envelope().customer,workspace_id:'context-b'}},{...envelope(),orders:[{...envelope().orders[0],business_context_id:'context-b'}]}]){const g=gateway(session(),body);assert.equal((await g.scopedCoreGet('/v1/customers','https://ui.test/api/customers','customers.view')).status,503);}
});
test('order client validates returned scope and preserves unavailable monetary values',async()=>{
 const previous=globalThis.fetch;let foreign=false;globalThis.fetch=async()=>Response.json({...envelope(),customer:undefined,orders:[{order:{...envelope().orders[0],organization_id:foreign?'other':'client-a',amount:undefined,status:'paid'},customer:{id:'p'}}],next_offset:null});
 try{const r=new ProductionOrderRepository(),scope={authenticated:true,workspaceId:'context-a',organizationId:'client-a',businessContextId:'context-a',session:{}};assert.equal((await r.listOrders(scope,{}))[0].revenueAvailable,false);foreign=true;await assert.rejects(()=>r.listOrders(scope,{}),/scope unavailable/);}finally{globalThis.fetch=previous;}
});
