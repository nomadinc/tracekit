import test from 'node:test';
import assert from 'node:assert/strict';
import { projectOrderCosts, summarizeOrderCosts, addAmounts } from '../../shared/product-cost-profitability';
import { retainedLineCoverage, readMissionControlProfitability, readOrderProfitability } from '../lib/product-costs/order-profitability';
import type { Scope, Order, Line, Product, CostRule } from '../../shared/product-cost-profitability';
const scope: Scope={organizationId:'stem',businessContextId:'stem-context',from:'2026-11-01T00:00:00Z',to:'2026-12-01T00:00:00Z'};
const order: Order={id:'canonical',organizationId:'stem',businessContextId:'stem-context',connectionId:'connection',providerAccountId:'account',platform:'next29',occurredAt:'2026-11-10T00:00:00Z',gross:'100.00',currency:'USD'};
const line: Line={id:'line',orderId:order.id,organizationId:'stem',connectionId:'connection',providerAccountId:'account',productId:'product',quantity:'2',evidenceId:'evidence',currency:'USD'};
const product: Product={id:'product',organizationId:'stem',connectionId:'connection',providerAccountId:'account',platform:'next29',sku:'sku',name:'Product',unitsPerItem:'4',evidenceId:'evidence'};
const rule: CostRule={id:'rule',organizationId:'stem',platform:'next29',sku:'sku',productName:'Product',packageQuantity:'4',packageCost:'10.25',shippingCost:'2.00',currency:'USD',active:true,allowUnitFallback:false,shippingBasis:'per_package'};
function project(o: Partial<Order>={},l: Partial<Line>={},p: Partial<Product>={},r: Partial<CostRule>={},complete=true){return projectOrderCosts(scope,{...order,...o},[{...line,...l}],[{...product,...p}],[{...rule,...r}],complete);}
test('Two purchased four-unit packages cost two packages, not eight packages',()=>{const r=project();assert.equal(r.cogs.amount,'20.5');assert.equal(r.shipping.amount,'4');assert.equal(r.grossContribution.amount,'75.5');assert.equal(r.netProfit.amount,null);});
for(const currency of ['USD','GBP','EUR'])test(currency+' exact independent monetary identity',()=>{const r=project({currency},{currency},{},{currency});assert.equal(r.currency,currency);assert.equal(r.cogs.amount,'20.5');});
test('Unit-cost fallback requires explicit authorization and verified package units',()=>{assert.equal(project({},{},{},{packageQuantity:'1',packageCost:'1',shippingCost:'0'}).cogs.amount,null);assert.equal(project({},{},{},{packageQuantity:'1',packageCost:'1',shippingCost:'0',allowUnitFallback:true}).cogs.amount,'8');});
for(const [field,value] of [['packageCost',null],['packageCost',''],['packageCost','-1'],['packageCost','1e3'],['packageCost','NaN'],['shippingCost',null]] as const)test('Unavailable or invalid '+field+'='+value,()=>{const r=project({},{},{},{[field]:value});assert.equal(r.grossContribution.amount,null);});
test('Explicit zero costs remain available',()=>{const r=project({},{},{},{packageCost:'0',shippingCost:'0'});assert.equal(r.cogs.amount,'0');assert.equal(r.shipping.amount,'0');assert.equal(r.grossContribution.amount,'100');});
test('Exact decimal precision never uses Number arithmetic',()=>{assert.equal(addAmounts(['1.000000000000000001','-1']),'0.000000000000000001');assert.equal(project({gross:'100.000000000000000001'}).grossContribution.amount,'75.500000000000000001');});
for(const q of ['0','-1','1.5','', '1000000000'])test('Invalid purchased quantity '+q,()=>assert.equal(project({},{quantity:q}).cogs.amount,null));
test('NUMERIC integer quantity with trailing scale is accepted exactly',()=>assert.equal(project({},{quantity:'2.000'}).cogs.amount,'20.5'));
test('Unique owner rule defines configured package when provider metadata has no package size',()=>assert.equal(project({},{},{unitsPerItem:null}).cogs.amount,'20.5'));
for(const p of ['0','2','bogus'])test('Contradictory or invalid package evidence '+p,()=>assert.equal(project({},{},{unitsPerItem:p}).cogs.amount,null));
for(const field of ['organizationId','businessContextId','connectionId','providerAccountId'] as const)test('Foreign or missing Order '+field,()=>assert.equal(project({[field]:field==='organizationId'||field==='businessContextId'?'foreign':''}).cogs.amount,null));
for(const field of ['organizationId','connectionId','providerAccountId','orderId'] as const)test('Cross-tenant line '+field,()=>assert.equal(project({},{[field]:'foreign'}).cogs.amount,null));
test('Foreign rule is never adopted',()=>assert.equal(project({},{},{},{organizationId:'nh'}).cogs.amount,null));
test('Foreign provider product is never adopted',()=>assert.equal(project({},{},{providerAccountId:'nh'}).cogs.amount,null));
test('Inactive rule does not cost an order',()=>assert.equal(project({},{},{},{active:false}).cogs.amount,null));
test('Currency mismatch is unavailable without FX',()=>assert.equal(project({},{},{},{currency:'EUR'}).cogs.amount,null));
test('Incomplete or empty line sets never certify zero',()=>{assert.equal(project({},{},{},{},false).cogs.amount,null);assert.equal(projectOrderCosts(scope,order,[],[product],[rule],true).cogs.amount,null);});
test('Duplicate lines reject instead of double-counting',()=>assert.equal(projectOrderCosts(scope,order,[line,line],[product],[rule],true).cogs.amount,null));
test('Ambiguous rules reject',()=>assert.equal(projectOrderCosts(scope,order,[line],[product],[rule,{...rule,id:'rule2'}],true).cogs.amount,null));
test('Overlapping SKU across accounts cannot select an org-wide legacy rule',()=>assert.equal(projectOrderCosts(scope,order,[line],[product,{...product,id:'nh-product',providerAccountId:'nh'}],[rule],true).cogs.amount,null));
test('Contradictory SKU/name is not an OR match',()=>assert.equal(project({},{},{},{productName:'Other'}).cogs.amount,null));
test('Unqualified nonzero shipping stays unavailable',()=>assert.equal(project({},{},{},{shippingBasis:null}).grossContribution.amount,null));
test('Shipping is applied once per purchased package; no additive ledger path',()=>{const r=project({...order,...({shipping_cost:'999',customer_shipping:'15'} as any)});assert.equal(r.shipping.amount,'4');assert.equal(r.grossContribution.amount,'75.5');});
test('Loss and zero revenue are retained without fake margin',()=>{assert.equal(project({gross:'0'}).grossContribution.amount,'-24.5');assert.equal(project({gross:'10'}).grossContribution.amount,'-14.5');});
test('Currencies remain separate in Mission Control projection',()=>{const a=project(),b=project({currency:'EUR'},{currency:'EUR'},{},{currency:'EUR'});const summary=summarizeOrderCosts([a,b]);assert.equal(summary.length,2);assert.deepEqual(summary.map(r=>r.cogs.amount),['20.5','20.5']);});
test('A missing cost invalidates only its currency cohort and never sums partial costs',()=>{const summary=summarizeOrderCosts([project(),project({},{},{},{packageCost:null})]);assert.equal(summary[0].cogs.amount,null);});
const retained={provider_order_id:'103104',evidence_id:'evidence',raw_json:{id:103104,lines:[{id:2443,quantity:2}]}};
const retainedLines=[{source_line_key:'2443',evidence_id:'evidence',quantity:'2.000'}];
test('Original source line keys, quantities and evidence verify completeness',()=>assert.equal(retainedLineCoverage(retained,retainedLines),true));
for(const [name,o,l] of [ ['missing line',retained,[]],['new payload',{...retained,evidence_id:'other'},retainedLines],['wrong quantity',retained,[{...retainedLines[0],quantity:'3'}]],['duplicate source',{...retained,raw_json:{id:103104,lines:[{id:2443,quantity:2},{id:2443,quantity:2}]}},[...retainedLines,...retainedLines]],['wrong order',{...retained,provider_order_id:'other'},retainedLines]] as const)test('Coverage fails '+name,()=>assert.equal(retainedLineCoverage(o,[...l]),false));
const session:any={user:{id:'actor',status:'active'},externalWorkosUserId:'workos',membership:{id:'membership',organizationId:'stem',status:'active'},activeAccount:{id:'owner'},activeOrganization:{id:'stem',accountId:'owner',name:'Stem'},availableOrganizations:[{id:'stem'}],effectivePermissions:['organizations.view','financials.view','orders.view_financials','orders.view','product_costs.view'],activeBusinessContextId:'stem-context',accessibleBusinessContexts:[{id:'stem-context',organizationId:'stem'}],correlationId:'correlation'};
function persistence(){let requests:string[]=[];return {requests,request:async(path:string,init?:RequestInit)=>{requests.push(path);if(path.startsWith('tracekit_context_publication_routes?'))return [];if(path.startsWith('rpc/')){assert.equal(JSON.parse(String(init?.body)).p_operation,'read');return [{ok:true,organizationId:'stem',rules:[{id:'rule'}]}];}if(path.startsWith('platform_orders?'))return [{canonical_order_id:'canonical',organization_id:'stem',business_context_id:'stem-context',connection_id:'connection',provider_account_id:'account',platform:'next29',order_ts:'2026-11-10T00:00:00Z',gross_amount:'100',currency:'USD',...retained}];if(path.startsWith('commerce_order_lines?'))return [{id:'line',organization_id:'stem',canonical_order_id:'canonical',connection_id:'connection',provider_account_id:'account',provider_product_id:'product',currency:'USD',...retainedLines[0]}];if(path.startsWith('commerce_provider_products?'))return [{id:'product',organization_id:'stem',connection_id:'connection',provider_account_id:'account',title:'Product',evidence_id:'evidence',metadata:{provider:'next29',sku:'sku',package_quantity:4}}];return [{id:'rule',organization_id:'stem',platform:'next29',sku:'sku',product_name:'Product',package_quantity:'4',package_cost:'10.25',shipping_cost:'2',currency:'USD',is_active:true,allow_unit_fallback:false}];},count:async()=>1};}
test('Actual read adapter binds session scope and uses text casts, complete bounded reads and governed read RPC',async()=>{const p=persistence();const r=await readOrderProfitability(session,scope.from,scope.to,p);assert.equal(r.orders[0].cogs.amount,'20.5');assert.ok(p.requests.slice(1).every(path=>path.includes('organization_id=eq.stem')));assert.ok(p.requests[1].includes('business_context_id=eq.stem-context'));assert.ok(p.requests.some(path=>path.includes('package_cost::text')));});
for(const permission of ['financials.view','orders.view_financials','orders.view','product_costs.view','organizations.view'])test('Permission denied before persistence: '+permission,async()=>{const p=persistence();await assert.rejects(readOrderProfitability({...session,effectivePermissions:session.effectivePermissions.filter((x:string)=>x!==permission)},scope.from,scope.to,p));assert.equal(p.requests.length,0);});
test('Foreign active account stops before any RPC',async()=>{const p=persistence();const r=await readOrderProfitability({...session,activeAccount:{id:'foreign'}},scope.from,scope.to,p);assert.equal(r.status,'unavailable');assert.equal(p.requests.length,0);});
test('Truncated PostgREST page cannot certify costs',async()=>{const p=persistence();p.count=async()=>2;await assert.rejects(readOrderProfitability(session,scope.from,scope.to,p));});

test('Window boundaries are half-open and never cost a foreign period',()=>{assert.equal(project({occurredAt:scope.from}).cogs.amount,'20.5');assert.equal(project({occurredAt:scope.to}).cogs.amount,null);});
test('Unknown currency remains unavailable',()=>assert.equal(project({currency:null}).cogs.amount,null));
test('Historical inflated line gross is not reused as a cost or a revenue input',()=>{const r=project({},{...({gross_amount:'215.96',unit_amount:'107.98'} as any)});assert.equal(r.cogs.amount,'20.5');assert.equal(r.grossContribution.amount,'75.5');});
test('No canonical order number fallback',()=>assert.equal(project({id:''}).cogs.amount,null));
test('Empty cohorts do not assert certified zero',()=>assert.deepEqual(summarizeOrderCosts([]),[]));
test('All data requests are GETs except the existing read-only authorized catalog RPC',async()=>{const p=persistence();const original=p.request;p.request=async(path,init)=>{assert.ok(!init?.method||init.method==='POST'&&path==='rpc/tracekit_product_costs_v1'&&JSON.parse(String(init.body)).p_operation==='read');return original(path,init);};await readOrderProfitability(session,scope.from,scope.to,p);});
test('Actual adapter provides usable gross contribution for exact product costs and explicitly zero shipping',async()=>{const p=persistence();const original=p.request;p.request=async(path,init)=>{const rows=await original(path,init);if(path.startsWith('tracekit_product_cost_rules?'))return rows.map(r=>({...r,shipping_cost:'0'}));if(path.startsWith('commerce_provider_products?'))return rows.map(r=>({...r,metadata:{provider:'next29',sku:'sku'}}));return rows;};const result=await readOrderProfitability(session,scope.from,scope.to,p);assert.equal(result.orders[0].cogs.amount,'20.5');assert.equal(result.orders[0].shipping.amount,'0');assert.equal(result.orders[0].grossContribution.amount,'79.5');});
test('Nonzero shipping in legacy storage does not invent a per-order/per-package basis',async()=>{const r=await readOrderProfitability(session,scope.from,scope.to,persistence());assert.equal(r.orders[0].shipping.amount,null);assert.equal(r.orders[0].grossContribution.amount,null);assert.equal(r.orders[0].cogs.amount,'20.5');});
test('Foreign returned metadata fails closed rather than being exposed',async()=>{const p=persistence();const original=p.request;p.request=async(path,init)=>{const rows=await original(path,init);return path.startsWith('commerce_provider_products?')?rows.map(r=>({...r,organization_id:'nh'})):rows;};const r=await readOrderProfitability(session,scope.from,scope.to,p);assert.equal(r.status,'unavailable');assert.equal(r.orders.length,0);});
test('Duplicate canonical observations fail closed',async()=>{const p=persistence();const original=p.request;p.request=async(path,init)=>{const rows=await original(path,init);return path.startsWith('platform_orders?')?[...rows,...rows]:rows;};p.count=async(path?:string)=>path?.startsWith('platform_orders?')?2:1;await assert.rejects(readOrderProfitability(session,scope.from,scope.to,p));});
test('Base and upsell Orders remain separate canonical projections',()=>{const a=project(),b=projectOrderCosts(scope,{...order,id:'upsell',gross:'50'},[{...line,id:'upsell-line',orderId:'upsell',quantity:'1'}],[product],[rule],true);assert.equal(a.orderId,'canonical');assert.equal(b.orderId,'upsell');assert.equal(summarizeOrderCosts([a,b])[0].cogs.amount,'30.75');});

// CPP-02: exercise the real row adapter; malformed evidence must never become null.
for (const [name, value] of [['false',false],['true',true],['fraction',4.5],['unsafe integer',9007199254740992],['empty',''],['object',{}],['array',[]],['invalid string','bad']] as const) {
 test('CPP-02 actual read rejects explicit malformed package '+name, async()=>{
  const p=persistence(), original=p.request;
  p.request=async(path,init)=>{const rows=await original(path,init);
   if(path.startsWith('tracekit_product_cost_rules?')) return rows.map(r=>({...r,shipping_cost:'0'}));
   return path.startsWith('commerce_provider_products?') ? rows.map(r=>({...r,metadata:{...r.metadata,package_quantity:value}})) : rows;
  };
  const r=await readOrderProfitability(session,scope.from,scope.to,p);
  assert.equal(r.orders[0].cogs.amount,null);assert.equal(r.orders[0].grossContribution.amount,null);
 });
}
for (const [name, metadata] of [['absent',{provider:'next29',sku:'sku'}],['null',{provider:'next29',sku:'sku',package_quantity:null}],['integer',{provider:'next29',sku:'sku',package_quantity:4}],['integer string',{provider:'next29',sku:'sku',package_quantity:'4'}]] as const) {
 test('CPP-02 actual read preserves '+name+' package control',async()=>{
  const p=persistence(),original=p.request;p.request=async(path,init)=>{const rows=await original(path,init);
   if(path.startsWith('tracekit_product_cost_rules?'))return rows.map(r=>({...r,shipping_cost:'0'}));
   return path.startsWith('commerce_provider_products?')?rows.map(r=>({...r,metadata})):rows;};
  const r=await readOrderProfitability(session,scope.from,scope.to,p);
  assert.equal(r.orders[0].cogs.amount,'20.5');assert.equal(r.orders[0].grossContribution.amount,'79.5');
 });
}

test('workspace profitability response excludes order rows and singleton amounts',async()=>{
  const p=persistence();
  const viewer={...session,membership:{...session.membership,accountId:null},effectivePermissions:['organizations.view'],permissionOverrides:[]};
  const result=await readMissionControlProfitability(viewer,scope.from,scope.to,p);
  assert.equal(result.status,'unavailable');
  assert.deepEqual(result.currencies,[]);
  assert.equal(p.requests.length,0);
  assert.equal('orders' in result,false);
  await assert.rejects(readOrderProfitability(viewer,scope.from,scope.to,p));
});

test('Per-order shipping charges once for one or many packages and keeps exact COGS',()=>{
  for(const quantity of ['1','2']){
    const result=project({},{quantity},{},{shippingBasis:'per_order'});
    assert.equal(result.shipping.amount,'2');
    assert.equal(result.cogs.amount,quantity==='1'?'10.25':'20.5');
  }
  assert.equal(project({},{},{},{shippingBasis:'per_order',shippingCost:'0'}).shipping.amount,'0');
  assert.equal(project({},{},{},{shippingBasis:'per_order',shippingCost:null}).shipping.amount,null);
});
const secondProduct = {...product,id:'second',sku:'second',name:'Second'};
const mixedLines = [line,{...line,id:'second',productId:secondProduct.id,quantity:'1'}];
const firstOrderRule = {...rule,shippingBasis:'per_order'} as const;
const secondOrderRule = {...firstOrderRule,id:'other',sku:secondProduct.sku,productName:secondProduct.name};
const mixedCosts = (other: Partial<CostRule>, first: Partial<CostRule> = {}, lines = mixedLines) =>
  projectOrderCosts(scope,order,lines,[product,secondProduct],[{...firstOrderRule,...first},{...secondOrderRule,...other}],true);

test('Equal configured shipping expenses are applied once',()=>{
  const result=mixedCosts({shippingCost:'2.0'});
  assert.equal(result.shipping.amount,'2');
  assert.equal(result.cogs.amount,'30.75');
});

test('The highest qualified per-order expense is applied once in either line order',()=>{
  for(const lines of [mixedLines,[...mixedLines].reverse()]){
    const result=mixedCosts({shippingCost:'13.44'},{shippingCost:'6.70'},lines);
    assert.equal(result.shipping.amount,'13.44');
    assert.equal(result.cogs.amount,'30.75');
    assert.equal(result.grossContribution.amount,'55.81');
  }
});

test('Maximum selection preserves explicit zero and exact decimal precision',()=>{
  assert.equal(mixedCosts({shippingCost:'0'}).shipping.amount,'2');
  assert.equal(mixedCosts({shippingCost:'0'},{shippingCost:'0.00'}).shipping.amount,'0');
  assert.equal(mixedCosts({shippingCost:'2.000000000000000001'}).shipping.amount,'2.000000000000000001');
});

test('An unqualified product cannot be ignored to select a shipping expense',()=>{
  for(const other of [{shippingCost:null},{shippingBasis:null},{active:false},{currency:'GBP'}] as Partial<CostRule>[]){
    const result=mixedCosts(other);
    assert.equal(result.shipping.amount,null);
    assert.equal(result.grossContribution.amount,null);
  }
  assert.deepEqual(mixedCosts({shippingBasis:'per_package'}).shipping.reasons,['ambiguous_order_shipping_expense']);
});
