import test from 'node:test';
import assert from 'node:assert/strict';
import { ProductionOrderRepository } from '../lib/orders/production-repository';
const envelope=(tenant:string)=>({organization_id:tenant,workspace_id:tenant+'-context',business_context_id:tenant+'-context'});
const row=(tenant:string,id:string)=>({...envelope(tenant),platform:'next29',platform_order_id:id,order_id:id,order_ts:'2026-12-22T05:00:00Z',gross_amount:'12.50',currency:'USD',products:[{name:'Retained product',quantity:1}]});
for(const tenant of ['existing-tenant','new-tenant'])test(`eligible newly ingested orders appear on refresh for ${tenant}`,async()=>{
 const previous=globalThis.fetch;let current:any[]=[],calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({...envelope(tenant),orders:current.map(order=>({order,customer:{id:'customer',display_name:'Authorized profile'}})),next_offset:null})};
 try{const scope:any={authenticated:true,workspaceId:tenant+'-context',organizationId:tenant,businessContextId:tenant+'-context',session:{}};const repository=new ProductionOrderRepository();assert.equal((await repository.listOrders(scope)).length,0);current=[row(tenant,'next29:1')];assert.equal((await repository.listOrders(scope))[0].id,'next29:1');assert.equal(calls,2);}finally{globalThis.fetch=previous}
});
test('customer-filtered Orders traverses every canonical page and deduplicates overlaps',async()=>{
 const previous=globalThis.fetch;const offsets:number[]=[];
 globalThis.fetch=async(input)=>{const u=new URL(String(input),'https://fixture.invalid');assert.equal(u.searchParams.get('person_id'),'customer');const offset=Number(u.searchParams.get('offset'));offsets.push(offset);return Response.json({...envelope('tenant'),orders:(offset===0?['a','b']:['b','c']).map(id=>({order:row('tenant',id),customer:{id:'customer'}})),next_offset:offset===0?2:null})};
 try{const rows=await new ProductionOrderRepository().listOrders({authenticated:true,workspaceId:'tenant-context',organizationId:'tenant',businessContextId:'tenant-context',session:{}} as any,{customerId:'customer'});assert.deepEqual(rows.map(r=>r.id),['a','b','c']);assert.deepEqual(offsets,[0,2]);}finally{globalThis.fetch=previous}
});
test('authorized order facts remain visible when customer enrichment is denied',async()=>{
 const previous=globalThis.fetch;
 globalThis.fetch=async input=>String(input).startsWith('/api/customer-orders')?Response.json({...envelope('tenant'),orders:[{order:row('tenant','order'),customer:{id:'customer'}}],next_offset:null}):Response.json({error:'Unavailable'},{status:404});
 try{const value=await new ProductionOrderRepository().loadWorkspace({authenticated:true,workspaceId:'tenant-context',organizationId:'tenant',businessContextId:'tenant-context',session:{}} as any,'order');assert.equal(value?.commerceRecords?.[0].products[0].name,'Retained product');assert.equal(value?.order.profit,null);assert.equal(value?.attribution.affiliate,'Not observed');assert.equal(value?.timeline.length,0);assert.match(value!.trackingExplanation,/unavailable/);}finally{globalThis.fetch=previous}
});
