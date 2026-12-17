import test from 'node:test';
import assert from 'node:assert/strict';
import { createStemBetaCoreFixture } from './helpers/stem-beta-core';
import { ProductionCustomerRepository } from '../lib/customers/production-repository';
import { ProductionOrderRepository } from '../lib/orders/production-repository';

test('native publication -> actual Core -> authorized API projection -> production list/detail repositories',async t=>{
  const f=await createStemBetaCoreFixture();t.after(()=>f.db.close());
  const previous=globalThis.fetch;
  const previousWindow=(globalThis as any).window;(globalThis as any).window={};t.after(()=>{if(previousWindow===undefined)delete (globalThis as any).window;else (globalThis as any).window=previousWindow;});globalThis.fetch=async input=>f.api(String(input));t.after(()=>{globalThis.fetch=previous;});
  const scope={authenticated:true,organizationId:f.org,businessContextId:'workspace',workspaceId:'workspace',session:{}} as any;
  const customers=new ProductionCustomerRepository(),orders=new ProductionOrderRepository();
  const people=await customers.listCustomers(scope,{});assert.equal(people.length,2);
  assert.ok(people.some(p=>p.name==='Synthetic Alice'));assert.ok(people.some(p=>p.name==='Synthetic Bob'));
  const sales=await orders.listOrders(scope,{});assert.equal(sales.length,3);assert.ok(sales.every(o=>!o.revenueAvailable));
  for(const person of people){const detail=await customers.loadWorkspace(scope,person.id);assert.ok(detail);}
  for(const sale of sales){const detail=await orders.loadWorkspace(scope,sale.id);assert.equal(detail?.order.id,sale.id);assert.equal(detail?.timeline.length,0);}
  const response=await f.api('/api/customers');const body=JSON.stringify(await response.json());
  assert.equal(response.status,200);assert.doesNotMatch(body,/@synthetic.invalid|raw_json|primary_email|gross_amount/);
  const old=await f.api('/api/customers?business_context_id=other&workspace_id=other');assert.equal(old.status,404);
  assert.equal((await f.api('/api/customers','orders-only')).status,404);
  assert.equal((await f.api('/api/customer-orders','orders-only')).status,200);
  // New eligible order becomes visible in the same API/repositories without replay or refresh mutation.
  await f.ingest('beta-104','Synthetic Carol');
  assert.equal((await customers.listCustomers(scope,{})).length,3);
  assert.equal((await orders.listOrders(scope,{})).length,4);
  await f.ingest('beta-104','Synthetic Carol');assert.equal((await orders.listOrders(scope,{})).length,4);
  for(const [id,extra] of [['pending',{synthetic_status_norm:'pending'}],['canceled',{synthetic_status_norm:'cancelled'}],['test',{test:'true'}]]) {
    await f.ingest(id,'Synthetic ineligible '+id,extra);
  }
  assert.equal((await orders.listOrders(scope,{})).length,4);
  assert.equal((await customers.listCustomers(scope,{})).length,3);

});
