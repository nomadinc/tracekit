import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {qualifyNext29ShopifyMirror as qualify,canonicalMirrorCostGroups as groups,type MirrorOrder,type RetainedMirrorEvidence} from '../lib/mission-control/canonical-mirror-cogs';
import type {OrderProfitability} from '../../shared/product-cost-profitability';
function fixture(){
  const scope={organizationId:'org',accountId:'account',businessContextId:null,mode:'authorized_organization_portfolio' as const,from:'2026-01-01T00:00:00Z',to:'2026-02-01T00:00:00Z'};
  const origin:MirrorOrder={id:'origin',organizationId:'org',accountId:'account',businessContextId:null,connectionId:'nc',providerAccountId:'na',providerOrderId:'100',evidenceId:'ne',currency:'USD',occurredAt:'2026-01-31T12:00:00Z',platform:'next29'};
  const copy:MirrorOrder={...origin,id:'copy',connectionId:'sc',providerAccountId:'sa',providerOrderId:'gid://shopify/Order/200',evidenceId:'se',occurredAt:'2026-02-02T00:00:00Z',platform:'shopify'};
  const next={provider:'next29',resource:'order',sourceObjectId:'100',payload:{number:'100',is_test:false,currency:'USD',lines:[{id:50,product_id:1,variant_id:2,quantity:2,currency:'USD'}]}};
  const shop={id:copy.providerOrderId,test:false,currencyCode:'USD',lineItems:{nodes:[{id:'gid://shopify/LineItem/300',quantity:2,sku:null,product:{id:'gid://shopify/Product/400'},variant:{id:'gid://shopify/ProductVariant/500'},customAttributes:[{key:'_external_reference',value:'50'}]}],pageInfo:{hasNextPage:false}}};
  const evidence=(o:MirrorOrder,p:unknown):RetainedMirrorEvidence=>{const bytes=Buffer.from(JSON.stringify(p));return{id:o.evidenceId,organizationId:o.organizationId,connectionId:o.connectionId,providerAccountId:o.providerAccountId,sourceObjectType:`${o.platform}_order`,sourceObjectId:o.providerOrderId,payloadHash:createHash('sha256').update(bytes).digest('hex'),bytes};};
  const proof=()=>qualify(scope,origin,copy,evidence(origin,next),evidence(copy,shop));
  const available={amount:'7.60',state:'available' as const,reasons:[]};
  const costs=new Map<string,OrderProfitability>([['origin',{orderId:'origin',currency:'USD',cogs:available,shipping:available,grossContribution:available,netProfit:{amount:null,state:'unavailable',reasons:[]},ruleIds:['rule'],basis:'configured_costs_current_at_read',qualification:'qualified'}]]);
  return{scope,origin,copy,next,shop,evidence,proof,costs};
}
test('exact retained line identity permits missing Shopify SKU only in mirror branch',()=>{const f=fixture(),p=f.proof();assert.equal(p.lines[0].originLineId,'50');assert.equal(p.fulfillmentCoverage,'complete');assert.equal(groups(f.scope,[p],f.costs)[0].cogs.amount,'7.60');});
test('economic sale retains origin date despite later fulfillment',()=>{const f=fixture();assert.equal(groups(f.scope,[f.proof()],f.costs)[0].recognizedAt,f.origin.occurredAt);assert.equal(groups({...f.scope,from:'2026-02-01',to:'2026-03-01'},[f.proof()],f.costs).length,0);});
test('origin quantities preserved with explicit partial fulfillment',()=>{const f=fixture();f.shop.lineItems.nodes[0].quantity=1;const r=groups(f.scope,[f.proof()],f.costs)[0];assert.equal(r.fulfillmentCoverage,'partial');assert.equal(r.lines[0].originQuantity,'2');assert.equal(r.lines[0].fulfillmentQuantity,'1');assert.equal(r.cogs.amount,'7.60');});
test('missing origin line in fulfillment is explicit, not zero-cost source',()=>{const f=fixture();f.next.payload.lines.push({id:51,product_id:3,variant_id:4,quantity:1,currency:'USD'});assert.equal(f.proof().fulfillmentCoverage,'partial');});
for(const field of ['organizationId','accountId','connectionId','providerAccountId','evidenceId','providerOrderId'] as const)test(`contradictory ${field} fails closed`,()=>{const f=fixture(),e=f.evidence(f.copy,f.shop);assert.throws(()=>qualify(f.scope,f.origin,{...f.copy,[field]:'foreign'},f.evidence(f.origin,f.next),e));});
test('selected-context cannot consume NULL provenance',()=>{const f=fixture();assert.throws(()=>qualify({...f.scope,mode:'business_context',businessContextId:'context'},f.origin,f.copy,f.evidence(f.origin,f.next),f.evidence(f.copy,f.shop)));});
test('tampered evidence bytes rejected',()=>{const f=fixture(),e=f.evidence(f.copy,f.shop);e.bytes=Buffer.from('{}');assert.throws(()=>qualify(f.scope,f.origin,f.copy,f.evidence(f.origin,f.next),e));});
test('unmapped line reference rejected without fallback',()=>{const f=fixture();f.shop.lineItems.nodes[0].customAttributes[0].value='999';assert.throws(f.proof);});
test('duplicate source line rejected',()=>{const f=fixture();f.shop.lineItems.nodes.push({...f.shop.lineItems.nodes[0],id:'gid://shopify/LineItem/301'});assert.throws(f.proof);});
test('ambiguous external reference rejected',()=>{const f=fixture();f.shop.lineItems.nodes[0].customAttributes.push({key:'_external_reference',value:'50'});assert.throws(f.proof);});
test('excess fulfillment quantity rejected',()=>{const f=fixture();f.shop.lineItems.nodes[0].quantity=3;assert.throws(f.proof);});
test('test origins and missing Shopify test status rejected',()=>{const f=fixture();f.next.payload.is_test=true;assert.throws(f.proof);f.next.payload.is_test=false;delete (f.shop as any).test;assert.throws(f.proof);});
test('mixed currency rejected',()=>{const f=fixture();f.copy.currency='EUR';assert.throws(f.proof);});
test('incomplete Shopify pagination rejected',()=>{const f=fixture();f.shop.lineItems.pageInfo.hasNextPage=true;assert.throws(f.proof);});
test('duplicate groups and multiple fulfillment copies fail closed',()=>{const f=fixture(),p=f.proof();assert.throws(()=>groups(f.scope,[p,p],f.costs));});
test('serialized or caller-manufactured proof cannot certify a group',()=>{const f=fixture(),p=f.proof();assert.throws(()=>groups(f.scope,[JSON.parse(JSON.stringify(p))],f.costs));});
test('missing cost is unavailable, not zero',()=>{const f=fixture();assert.equal(groups(f.scope,[f.proof()],new Map())[0].cogs.state,'unavailable');});
test('explicit zero preserved',()=>{const f=fixture();f.costs.get('origin')!.cogs.amount='0';assert.equal(groups(f.scope,[f.proof()],f.costs)[0].cogs.amount,'0');});
test('contradictory original cost identity rejected',()=>{const f=fixture();f.costs.get('origin')!.orderId='foreign';assert.throws(()=>groups(f.scope,[f.proof()],f.costs));});
test('input source records and cost results remain unchanged',()=>{const f=fixture(),before=JSON.stringify([f.origin,f.copy,f.next,f.shop,[...f.costs]]);groups(f.scope,[f.proof()],f.costs);assert.equal(JSON.stringify([f.origin,f.copy,f.next,f.shop,[...f.costs]]),before);});

test('existing Shopify reader requests and retains original reference, test and completeness fields',async()=>{
  const {createShopifyAdminPageReader}=await import('../lib/commerce/shopify-core/admin-reader');
  const f=fixture();let calls=0;
  const reader=createShopifyAdminPageReader({shopDomain:'synthetic.myshopify.com',accessToken:'synthetic-token',fetchImpl:async(_u,init)=>{
    calls++;const q=JSON.parse(String(init?.body)).query;
    assert.match(q,/customAttributes\s*\{\s*key value\s*\}/);
    assert.match(q,/test sourceName/);assert.match(q,/pageInfo\s*\{\s*hasNextPage\s*\}/);
    return new Response(JSON.stringify({data:{orders:{nodes:[f.shop],pageInfo:{hasNextPage:false,endCursor:null}}}}),{status:200});
  }});
  const page=await reader({resource:'orders',checkpoint:{cursor:null,updatedAt:null,page:0}});
  assert.equal(calls,3);assert.equal(page.nodes.length,1);
  const payload=page.nodes[0];
  assert.equal(qualify(f.scope,f.origin,f.copy,f.evidence(f.origin,f.next),f.evidence(f.copy,payload)).lines[0].originLineId,'50');
});
