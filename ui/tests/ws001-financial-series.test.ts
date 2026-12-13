import test from 'node:test';
import assert from 'node:assert/strict';
import { readFinancialSeries, exactAverage } from '../lib/mission-control/financial-series';
import {retainedLineCoverage} from '../lib/product-costs/order-profitability';
type Row=Record<string,any>;
function fixture(){
  const session:any={user:{id:'actor',status:'active'},membership:{id:'membership',userId:'actor',accountId:'account',organizationId:'stem',status:'active'},activeOrganization:{id:'stem',accountId:'account'},activeAccount:{id:'account'},availableOrganizations:[{id:'stem'}],effectivePermissions:['organizations.view','orders.view','orders.view_financials','financials.view','product_costs.view'],accessibleBusinessContexts:[{id:'context',organizationId:'stem'}],activeBusinessContextId:'context',permissionOverrides:[]};
  const order:Row={id:'o',canonical_order_id:'canonical',organization_id:'stem',account_id:'account',business_context_id:null,connection_id:'c',provider_account_id:'a',platform:'next29',order_ts:'2026-11-10T02:00:00Z',gross_amount:'100.000000000000000001',currency:'USD',evidence_id:'ev',source_mapping_id:'map',provider_order_id:'103104',status:'paid',raw_json:{id:'103104',lines:[{id:'line',quantity:2}],is_test:false}};
  const data:Record<string,Row[]>={tracekit_business_contexts:[{id:'context',organization_id:'stem',status:'active'}],commerce_provider_connections:[{id:'c',organization_id:'stem',account_id:'account',provider:'next29'},{id:'ef',organization_id:'stem',account_id:'account',provider:'everflow'}],commerce_provider_accounts:[{id:'a',organization_id:'stem',connection_id:'c'},{id:'efa',organization_id:'stem',connection_id:'ef'}],platform_orders:[order],commerce_refund_events:[{id:'r',organization_id:'stem',connection_id:'c',provider_account_id:'a',canonical_order_id:'canonical',evidence_id:'refund-evidence',source_mapping_id:'map',provider_refund_id:'refund',amount:'5.10',currency:'USD',occurred_at:'2026-11-10T06:00:00Z'}],commerce_source_mappings:[{id:'map',organization_id:'stem',connection_id:'c',provider_account_id:'a',canonical_object_type:'order',canonical_object_id:'canonical'},{id:'efmap',source_object_type:'everflow_conversion',source_object_id:'conv',organization_id:'stem',connection_id:'ef',provider_account_id:'efa',canonical_object_type:'order',canonical_object_id:'canonical'}],conversions:[],everflow_conversion_events:[],commerce_order_lines:[{id:'l',organization_id:'stem',canonical_order_id:'canonical',connection_id:'c',provider_account_id:'a',provider_product_id:'p',evidence_id:'ev',source_line_key:'line',quantity:'2',currency:'USD'}],commerce_provider_products:[{id:'p',organization_id:'stem',connection_id:'c',provider_account_id:'a',title:'Product',evidence_id:'ev',metadata:{provider:'next29',sku:'sku'}}],tracekit_product_cost_rules:[{id:'rule',organization_id:'stem',platform:'next29',sku:'sku',product_name:'Product',package_quantity:'3',package_cost:'10.25',shipping_cost:'0',currency:'USD',is_active:true,allow_unit_fallback:false}]};
  const paths:string[]=[];let incomplete=false,costFailure=false;
  function selected(path:string){const name=path.split('?')[0];let rows=data[name]||[];const p=new URLSearchParams(path.split('?')[1]);const context=p.get('business_context_id');if(context)rows=rows.filter(r=>r.business_context_id===context.slice(3));const ids=p.get('id');if(ids?.startsWith('in.('))rows=rows.filter(r=>ids.slice(4,-1).split(',').includes(r.id));return rows;}
  const db={count:async(path:string)=>{paths.push(path);return selected(path).length;},request:async(path:string,init?:RequestInit)=>{paths.push(path);if(path.startsWith('rpc/')){if(costFailure)throw Error('RPC unavailable');return [{ok:true,organizationId:'stem',rules:data.tracekit_product_cost_rules}];}assert.equal(init,undefined);const p=new URLSearchParams(path.split('?')[1]),rows=selected(path);return incomplete?[]:rows.slice(Number(p.get('offset')||0),Number(p.get('offset')||0)+Number(p.get('limit')||500));}};
  const options={from:'2026-11-10T00:00:00Z',to:'2026-11-11T00:00:00Z',mode:'authorized_organization_portfolio' as const,granularity:'hour' as const};
  return {session,data,paths,db,options,run:()=>readFinancialSeries(session,options,db,Date.parse('2026-11-20Z')),incomplete:()=>{incomplete=true;},failCosts:()=>{costFailure=true;}};
}
test('actual adapter returns exact order value COGS contribution and observed refund with NULL context portfolio',async()=>{const f=fixture(),r=await f.run();assert.equal(r.totals.USD.observed_order_value.value,'100.000000000000000001');assert.equal(r.totals.USD.product_cogs.value,'20.5');assert.equal(r.totals.USD.gross_contribution.value,'79.500000000000000001');assert.equal(r.totals.USD.refund_amount.value,'5.1');assert.equal(r.totals.USD.refund_count.value,'1');assert.equal(r.scope.businessContextId,null);assert.equal(f.data.platform_orders[0].business_context_id,null);assert.equal(r.points.length,72);assert.equal(r.totals.EUR.observed_order_value.value,null);assert.equal(r.comparison.state,'unavailable');assert.equal(r.totals.USD.net_profit.value,null);});
test('selected context never adopts NULL historical provenance',async()=>{const f=fixture();const r=await readFinancialSeries(f.session,{...f.options,mode:'business_context'},f.db);assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.totals.USD.refund_amount.value,null);assert.ok(f.paths.some(p=>p.includes('business_context_id=eq.context')));});
test('aggregate-only disclosure withholds all monetary fields across overlapping views',async()=>{
  const f=fixture();
  f.session.effectivePermissions=['organizations.view'];
  Object.assign(f.data.platform_orders[0],{business_context_id:'context'});
  f.data.platform_orders.push({...f.data.platform_orders[0],id:'second',provider_order_id:'second',canonical_order_id:'second',gross_amount:'50'});
  for(const mode of ['business_context','authorized_organization_portfolio'] as const){
    const r=await readFinancialSeries(f.session,{...f.options,mode},f.db);
    assert.equal(r.totals.USD.order_count.value,'2');
    for(const metrics of [r.totals.USD,r.previous.totals.USD,...r.points.map(point=>point.metrics)]){
      for(const [key,metric] of Object.entries(metrics)){
        if(!['order_count','refund_count','chargeback_count'].includes(key)){
          assert.equal(metric.value,null);
          assert.equal(metric.observedValue,undefined);
        }
      }
    }
  }
});
test('applicable explicit financial denials stop before financial persistence',async()=>{
  for(const capability of ['financials.view','orders.view_financials']){
    const f=fixture();
    f.session.permissionOverrides=[{capability,effect:'deny',organizationId:'stem',resourceType:null,resourceId:null}];
    await assert.rejects(f.run);
    assert.equal(f.paths.length,0);
  }
});
test('authoritative portfolio rejects stale same-count Context IDs before financial reads',async()=>{
  const f=fixture();
  f.data.tracekit_business_contexts[0].id='different-context';
  await assert.rejects(f.run);
  assert.ok(f.paths.every(path=>path.startsWith('tracekit_business_contexts?')));
});
test('missing workspace access denies before persistence',async()=>{const f=fixture();f.session.effectivePermissions=[];await assert.rejects(f.run);assert.equal(f.paths.length,0);});
test('portfolio rejects narrower membership and resource restrictions',async()=>{const f=fixture();f.session.membership.organizationId=null;await assert.rejects(f.run);f.session.membership.organizationId='stem';f.session.permissionOverrides=[{resourceType:'business_context',resourceId:'other'}];await assert.rejects(f.run);});
test('cost authority failure does not blank supported financial metrics',async()=>{const f=fixture();f.failCosts();const r=await f.run();assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.totals.USD.product_cogs.value,null);});
test('product-cost permission remains independently restricted',async()=>{const f=fixture();f.session.effectivePermissions=f.session.effectivePermissions.filter((p:string)=>p!=='product_costs.view');const r=await f.run();assert.equal(r.totals.USD.product_cogs.state,'restricted');assert.equal(r.totals.USD.observed_order_value.value,'100.000000000000000001');});
test('cross-account provider provenance fails closed',async()=>{const f=fixture();f.data.platform_orders[0].provider_account_id='nh';await assert.rejects(f.run);});
test('incomplete page cannot certify period totals',async()=>{const f=fixture();f.incomplete();await assert.rejects(f.run);});
test('pagination loads more than the old 100-order sample',async()=>{const f=fixture();f.data.platform_orders=Array.from({length:601},(_,i)=>({...f.data.platform_orders[0],id:'o'+i,provider_order_id:'source'+i,canonical_order_id:'c'+i}));const r=await f.run();assert.equal(r.totals.USD.order_count.value,'601');assert.ok(f.paths.some(p=>p.includes('offset=500')));});
test('separate currencies and equivalent previous windows never invent zeros or percentage changes',async()=>{const f=fixture();f.data.platform_orders.push({...f.data.platform_orders[0],id:'gbp',provider_order_id:'gbp',canonical_order_id:'gbp',currency:'GBP',gross_amount:'9.99'},{...f.data.platform_orders[0],id:'prior',provider_order_id:'prior',canonical_order_id:'prior',order_ts:'2026-11-09T00:00:00Z',gross_amount:'20'});const r=await f.run();assert.equal(r.totals.GBP.observed_order_value.value,'9.99');assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.previous.totals.USD.observed_order_value.value,'20');assert.equal(r.previous.to,r.scope.from);});
test('test and cancelled records excluded without mutation',async()=>{const f=fixture();f.data.platform_orders[0].raw_json.is_test=true;let r=await f.run();assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.excluded.test,1);f.data.platform_orders[0].raw_json.is_test=false;f.data.platform_orders[0].status='cancelled';r=await f.run();assert.equal(r.excluded.cancelled,1);});
test('duplicate canonical and contradictory refund identities fail closed',async()=>{const f=fixture();f.data.platform_orders.push({...f.data.platform_orders[0],id:'second'});await assert.rejects(f.run);f.data.platform_orders.pop();f.data.commerce_refund_events.push({...f.data.commerce_refund_events[0],id:'r2',amount:'99'});await assert.rejects(f.run);});
test('observed zero differs from missing money',async()=>{const f=fixture();f.data.platform_orders[0].gross_amount='0';assert.equal((await f.run()).totals.USD.observed_order_value.value,'0');f.data.platform_orders[0].gross_amount=null;assert.equal((await f.run()).totals.USD.observed_order_value.value,null);});
test('Everflow authority is independent of historical commission mappings and only publishes proven Shopify aliases', async () => {
  const f = fixture();
  const order = f.data.platform_orders[0];
  order.raw_json.metadata = {nc_campaign_id:'campaign'};
  order.raw_json.attribution = {metadata:{everflow_transaction_id:'tid'}};
  const event = {id:'ef-event',organization_id:'stem',account_id:'account',connection_id:'ef',provider_account_id:'efa',
    source_identity:'identity',conversion_id:'conv',order_id:'103104',offer_id:'offer',transaction_id:'tid',
    conversion_at:'2026-11-10T01:00:00Z',payload_hash:'a'.repeat(64),evidence_id:'source',status:'approved',payout:'10',currency:'USD'};
  f.data.everflow_conversion_events=[event];
  assert.equal((await f.run()).totals.USD.affiliate_payouts.value,'-10');
  f.data.commerce_provider_connections.push({id:'shop',organization_id:'stem',account_id:'account',provider:'shopify'});
  f.data.commerce_provider_accounts.push({id:'shop-account',organization_id:'stem',connection_id:'shop'});
  const select = f.db.count.bind(f.db);
  const request = f.db.request.bind(f.db);
  f.db.count = async path => path.includes('platform=eq.shopify') ? 0 : select(path);
  f.db.request = async (path, init) => path.includes('platform=eq.shopify') ? [] : request(path, init);
  const read = (platform:'all'|'shopify') => readFinancialSeries(f.session,{...f.options,platform},f.db,Date.parse('2026-11-20Z'));
  assert.equal((await read('shopify')).totals.USD.affiliate_payouts.value,null);
  f.data.commerce_source_mappings.push({id:'mirror',organization_id:'stem',connection_id:'shop',provider_account_id:'shop-account',
    canonical_object_type:'order',canonical_object_id:'canonical',source_object_type:'order',source_object_id:'gid://shopify/Order/123',state:'active',payload_hash:'b'.repeat(64)});
  assert.equal((await read('shopify')).totals.USD.affiliate_payouts.value,'-10');
  assert.equal((await read('all')).totals.USD.affiliate_payouts.value,'-10');
  event.status='rejected';
  assert.equal((await read('all')).totals.USD.affiliate_payouts.value,null);
});
test('dedicated Next29 and All Platforms agree when transaction evidence exists only in the projected column', async () => {
  const f = fixture();
  const order = f.data.platform_orders[0];
  order.everflow_transaction_id = 'dedicated-column-tid';
  order.raw_json.metadata = {nc_campaign_id:'campaign'};
  assert.equal(order.raw_json.attribution, undefined);
  assert.equal(order.raw, undefined);
  f.data.everflow_conversion_events = [{
    id:'ef-event',organization_id:'stem',account_id:'account',connection_id:'ef',provider_account_id:'efa',
    source_identity:'identity',conversion_id:'conv',order_id:'103104',offer_id:'offer',
    transaction_id:'dedicated-column-tid',conversion_at:'2026-11-10T01:00:00Z',
    payload_hash:'a'.repeat(64),evidence_id:'source',status:'approved',payout:'10',currency:'USD',
  }];
  const request = f.db.request.bind(f.db);
  f.db.request = async (path, init) => {
    const rows = await request(path, init);
    if (!path.startsWith('platform_orders?')) return rows;
    const select = new URLSearchParams(path.split('?')[1]).get('select');
    assert.ok(select, 'Order reads must declare the database projection');
    const columns = select.split(',').map(column => column.replace(/::text$/, ''));
    return rows.map(row => Object.fromEntries(columns.map(column => [column, row[column]])));
  };
  const read = (platform:'next29'|'all') => readFinancialSeries(
    f.session, {...f.options, platform}, f.db, Date.parse('2026-11-20Z'),
  );
  const all = await read('all');
  assert.equal(all.totals.USD.affiliate_commission_obligations.value, '-10');
  const next29 = await read('next29');
  assert.equal(next29.totals.USD.affiliate_commission_obligations.value, '-10');
  assert.deepEqual(next29.totals.USD.affiliate_commission_obligations,
    all.totals.USD.affiliate_commission_obligations);
  assert.deepEqual(next29.points.map(point => point.metrics.affiliate_commission_obligations),
    all.points.map(point => point.metrics.affiliate_commission_obligations));
  assert.equal(order.everflow_transaction_id, 'dedicated-column-tid');
  assert.equal(order.raw_json.attribution, undefined);
});
test('average has explicit exact decimal rounding',()=>{assert.equal(exactAverage('1',3),'0.333333');assert.equal(exactAverage('0',2),'0.000000');assert.equal(exactAverage('1',0),null);});
test('invalid or future windows fail before data access',async()=>{const f=fixture();await assert.rejects(()=>readFinancialSeries(f.session,{...f.options,from:f.options.to},f.db));assert.equal(f.paths.length,0);});
test('missing costs expose known subtotal and covered count without asserting full COGS',async()=>{const f=fixture();f.data.platform_orders.push({...f.data.platform_orders[0],id:'second',provider_order_id:'other',canonical_order_id:'other'});const r=await f.run();assert.equal(r.totals.USD.product_cogs.value,null);assert.equal(r.totals.USD.product_cogs.observedValue,'20.5');assert.equal(r.totals.USD.product_cogs.qualifiedRecords,1);assert.equal(r.totals.USD.product_cogs.eligibleRecords,2);});
test('failed refund reader does not suppress period Order evidence',async()=>{const f=fixture();const original=f.db.count;f.db.count=async path=>{if(path.startsWith('commerce_refund_events'))throw Error('Unavailable');return original(path);};const r=await f.run();assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.totals.USD.refund_amount.value,null);});
test('organization-owned membership with NULL account uses verified organization owning account, never a foreign account',async()=>{const f=fixture();f.session.membership.accountId=null;assert.equal((await f.run()).totals.USD.product_cogs.value,'20.5');f.session.activeAccount.id='foreign';await assert.rejects(f.run);});
test('actual retained Next29 number envelope supports positive COGS without inventing raw.id or context',async()=>{const f=fixture();delete f.data.platform_orders[0].raw_json.id;f.data.platform_orders[0].raw_json.number='103104';const r=await f.run();assert.equal(r.totals.USD.product_cogs.value,'20.5');assert.equal(r.totals.USD.gross_contribution.value,'79.500000000000000001');assert.equal(f.data.platform_orders[0].raw_json.id,undefined);assert.equal(f.data.platform_orders[0].business_context_id,null);});
for(const number of ['other',null,false,9007199254740992])test('explicit invalid number cannot fall back to matching legacy id '+number,()=>{assert.equal(retainedLineCoverage({platform:'next29',provider_order_id:'103104',evidence_id:'ev',raw_json:{id:'103104',number,lines:[{id:'l',quantity:1}]}},[{source_line_key:'l',evidence_id:'ev',quantity:'1'}]),false);});

test('ledger proof reads only referenced evidence above the organization-wide cap', async () => {
  const f=fixture();
  const proof={id:'fee-proof',organization_id:'stem',connection_id:'c',provider_account_id:'a',payload_hash:'a'.repeat(64),deleted_at:null};
  f.data.commerce_evidence_records=[proof,...Array.from({length:33939},(_,i)=>({...proof,id:'unrelated-'+i}))];
  const fee={id:'fee',organization_id:'stem',connection_id:'c',provider_account_id:'a',canonical_order_id:'canonical',
    evidence_id:proof.id,source_mapping_id:'map',source_event_id:'source-fee',idempotency_key:'fee-key',
    ledger_type:'processor_fee',amount:'-3',currency:'USD',occurred_at:'2026-11-10T06:00:00Z',
    reconciliation_state:'reconciled',data_quality_state:'verified'};
  f.data.conversions=[fee,{...fee,id:'duplicate'}];
  assert.equal((await f.run()).totals.USD.merchant_fees.value,'-3');
  assert.ok(f.paths.filter(path=>path.startsWith('commerce_evidence_records?')).every(path=>
    path.includes('organization_id=eq.stem')&&path.includes('id=in.(fee-proof)')));
  proof.organization_id='foreign';
  assert.equal((await f.run()).totals.USD.merchant_fees.value,null);
  proof.organization_id='stem';
  f.data.commerce_evidence_records.shift();
  assert.equal((await f.run()).totals.USD.merchant_fees.value,null);
});

test('Stem Labs finance retains Next29 sales and refunds while Shopify is fulfillment only', async () => {
  const { stemLabsSalesPolicy: policy } = await import('../lib/commerce/stem-labs-sales-policy');
  const f = fixture();
  f.session.activeOrganization = { id: policy.organizationId, accountId: policy.accountId };
  f.session.activeAccount.id = policy.accountId;
  f.session.membership.organizationId = policy.organizationId;
  f.session.membership.accountId = policy.accountId;
  f.session.availableOrganizations[0].id = policy.organizationId;
  f.session.activeBusinessContextId = policy.businessContextId;
  f.session.accessibleBusinessContexts[0] = { id: policy.businessContextId, organizationId: policy.organizationId };
  for (const rows of Object.values(f.data)) for (const row of rows) {
    if (row.organization_id) row.organization_id = policy.organizationId;
    if (row.account_id) row.account_id = policy.accountId;
  }
  Object.assign(f.data.platform_orders[0], { business_context_id: policy.businessContextId });
  const original = f.data.platform_orders[0];
  original.status = 'archived';
  f.data.commerce_refund_events.push({
    ...f.data.commerce_refund_events[0], id:'test-refund', canonical_order_id:'test',
    source_mapping_id:'test-map', provider_refund_id:'test-refund',
  }, {
    ...f.data.commerce_refund_events[0], id:'canceled-refund', canonical_order_id:'canceled',
    source_mapping_id:'canceled-map', provider_refund_id:'canceled-refund', amount:'2',
  });
  const originalMapping = f.data.commerce_source_mappings[0];
  f.data.commerce_source_mappings.push(
    {...originalMapping, id:'test-map', canonical_object_id:'test'},
    {...originalMapping, id:'canceled-map', canonical_object_id:'canceled'},
  );
  f.data.platform_orders.push(
    { ...original, id:'copy', provider_order_id:'copy', canonical_order_id:'copy', connection_id:'shop', provider_account_id:'shop-account', platform:'shopify', gross_amount:'900' },
    { ...original, id:'test', provider_order_id:'test', canonical_order_id:'test', gross_amount:'800', raw_json:{is_test:'true'} },
    { ...original, id:'canceled', provider_order_id:'canceled', canonical_order_id:'canceled', gross_amount:'700', status:'canceled' },
  );
  const db = {
    count: async (path:string) => path.startsWith('platform_orders?') ? orderRows(path).length : f.db.count(path),
    request: async (path:string, init?:RequestInit) => path.startsWith('platform_orders?') ? orderRows(path) : f.db.request(path,init),
  };
  function orderRows(path:string) {
    const params = new URLSearchParams(path.split('?')[1]);
    if (params.get('id') === 'is.null' || params.has('or')) return [];
    return f.data.platform_orders.filter(row => row.platform === params.get('platform')?.slice(3) &&
      row.business_context_id === params.get('business_context_id')?.slice(3));
  }
  const opts = {...f.options,mode:'business_context' as const,canonicalReporting:true as const};
  const all = await readFinancialSeries(f.session,{...opts,platform:'all'},db);
  const next29 = await readFinancialSeries(f.session,{...opts,platform:'next29'},db);
  const shop = await readFinancialSeries(f.session,{...opts,platform:'shopify'},db);
  assert.equal(all.sourcePlatform,'all');
  assert.deepEqual(all.sourcePlatforms,['next29']);
  assert.deepEqual(all.totals,next29.totals);
  assert.equal(all.totals.USD.observed_order_value.value,'100.000000000000000001');
  assert.equal(all.totals.USD.refund_amount.value,'7.1');
  assert.equal(all.excluded.test,1);
  assert.equal(all.excluded.cancelled,1);
  assert.equal(shop.totals.USD.observed_order_value.value,null);
  assert.equal(shop.totals.USD.order_count.value,null);
  assert.equal(f.data.platform_orders.find(row => row.id === 'copy')?.gross_amount,'900');
});
