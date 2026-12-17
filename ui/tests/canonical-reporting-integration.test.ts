import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {readFinancialSeries} from '../lib/mission-control/financial-series';
import {canonicalReportingComposition} from '../lib/mission-control/canonical-reporting-composition';
import {persistNext29Order} from '../lib/commerce/next29-financial-persistence';
type Row=Record<string,any>;
function fixture(){
 const session:any={user:{id:'actor',status:'active'},externalWorkosUserId:'workos',correlationId:'test',membership:{id:'member',userId:'actor',accountId:'account',organizationId:'org',status:'active'},activeOrganization:{id:'org',accountId:'account'},activeAccount:{id:'account'},availableOrganizations:[{id:'org'}],effectivePermissions:['organizations.view','orders.view','orders.view_financials','financials.view','product_costs.view'],accessibleBusinessContexts:[{id:'ctx',organizationId:'org'}],activeBusinessContextId:'ctx',permissionOverrides:[]};
 const common={organization_id:'org',account_id:'account',business_context_id:null,currency:'USD',status:'paid',order_ts:'2026-11-10T01:00:00Z'};
 const n:Row={...common,id:'n',canonical_order_id:'nc',provider_order_id:'100',platform:'next29',connection_id:'next',provider_account_id:'na',evidence_id:'ne',source_mapping_id:'nm',gross_amount:'100',raw_json:{number:'100',is_test:false,currency:'USD',metadata:{nc_campaign_id:5},attribution:{metadata:{everflow_transaction_id:'tid'}},lines:[{id:50,quantity:2,currency:'USD',product_id:1,variant_id:2}]}};
 const shopBody={id:'gid://shopify/Order/200',test:false,sourceName:'8',app:{id:'gid://shopify/App/8',name:'29Next'},currencyCode:'USD',lineItems:{nodes:[{id:'gid://shopify/LineItem/300',quantity:2,sku:null,product:{id:'gid://shopify/Product/400'},variant:{id:'gid://shopify/ProductVariant/500'},customAttributes:[{key:'_external_reference',value:'50'}]}],pageInfo:{hasNextPage:false}}};
 const s:Row={...common,id:'s',canonical_order_id:'sc',provider_order_id:shopBody.id,platform:'shopify',connection_id:'shop',provider_account_id:'sa',evidence_id:'se',source_mapping_id:'sm',gross_amount:'100',raw_json:shopBody};
 const d:Record<string,Row[]>={tracekit_business_contexts:[{id:'ctx',organization_id:'org',status:'active'}],platform_orders:[n,s],commerce_provider_connections:[{id:'next',organization_id:'org',account_id:'account',provider:'next29'},{id:'shop',organization_id:'org',account_id:'account',provider:'shopify'},{id:'ef',organization_id:'org',account_id:'account',provider:'everflow'}],commerce_provider_accounts:[{id:'na',organization_id:'org',connection_id:'next'},{id:'sa',organization_id:'org',connection_id:'shop'},{id:'ea',organization_id:'org',connection_id:'ef'}],commerce_source_mappings:[],commerce_evidence_records:[],commerce_refund_events:[],conversions:[],everflow_conversion_events:[],commerce_order_lines:[{id:'nl',organization_id:'org',connection_id:'next',provider_account_id:'na',canonical_order_id:'nc',provider_product_id:'np',source_line_key:'50',evidence_id:'ne',quantity:'2',currency:'USD'}],commerce_provider_products:[{id:'np',organization_id:'org',connection_id:'next',provider_account_id:'na',provider_product_id:'1',title:'Product',evidence_id:'ne',metadata:{provider:'next29',sku:'N',package_quantity:1}}],tracekit_product_cost_rules:[{id:'r',organization_id:'org',platform:'next29',sku:'N',product_name:'Product',package_quantity:'1',package_cost:'10',shipping_cost:'0',currency:'USD',is_active:true,allow_unit_fallback:false}]};
 const bytes=new Map<string,Uint8Array<ArrayBuffer>>();
 // Count actual private-byte reads. organization_id=eq also contains the text
 // id=eq; query substring counts previously mislabeled reconciliation metadata
 // discovery as order proof reads in four regressions.
 const byteReads:string[]=[];
 function retain(o:Row,body:Row){const b=Buffer.from(JSON.stringify(o.platform==='next29'?{provider:'next29',resource:'order',sourceObjectId:o.provider_order_id,payload:body}:body)),hash=createHash('sha256').update(b).digest('hex'),ref=`commerce-evidence/org/${o.connection_id}/${o.provider_account_id}/${hash}`;bytes.set(ref,new Uint8Array(b));d.commerce_evidence_records=d.commerce_evidence_records.filter(e=>e.id!==o.evidence_id);d.commerce_evidence_records.push({id:o.evidence_id,organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,source_object_type:o.platform+'_order',source_object_id:o.provider_order_id,payload_hash:hash,storage_reference:ref});d.commerce_source_mappings=d.commerce_source_mappings.filter(m=>m.id!==o.source_mapping_id);d.commerce_source_mappings.push({id:o.source_mapping_id,organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,canonical_object_type:'order',canonical_object_id:o.canonical_order_id,source_object_id:o.provider_order_id,source_object_type:o.platform==='next29'?'next29_order':'order',state:'active',payload_hash:hash});}
 retain(n,n.raw_json);retain(s,s.raw_json);
 const paths:string[]=[];
 function selected(path:string){const [table,qs]=path.split('?'),p=new URLSearchParams(qs);return(d[table]??[]).filter(r=>[...p].every(([k,v])=>!v.startsWith('eq.')||String(r[k])===v.slice(3))).filter(r=>{const f=p.get('platform');return!f||!f.startsWith('in.')||f.slice(4,-1).split(',').includes(r.platform);});}
 const db={evidenceStore:{getAuthorized:async(i:{storageReference:string})=>{byteReads.push(i.storageReference);return bytes.get(i.storageReference)??null;}},count:async(p:string)=>{paths.push(p);return selected(p).length;},request:async(p:string,init?:RequestInit)=>{paths.push(p);if(p.startsWith('rpc/')){assert.equal(JSON.parse(String(init?.body)).p_operation,'read');return[{ok:true,organizationId:'org',rules:d.tracekit_product_cost_rules}];}assert.equal(init,undefined);const u=new URLSearchParams(p.split('?')[1]),r=selected(p);return r.slice(Number(u.get('offset')??0),Number(u.get('offset')??0)+Number(u.get('limit')??500));}};
 const opts={from:'2026-11-10T00:00:00Z',to:'2026-11-11T00:00:00Z',mode:'authorized_organization_portfolio' as const,granularity:'hour' as const,canonicalReporting:true as const};
 return{session,n,s,d,db,bytes,byteReads,retain,paths,opts,run:(platform:'all'|'shopify'|'next29'='all')=>readFinancialSeries(session,{...opts,platform},db,Date.parse('2026-11-20Z'))};
}
test('actual adapter deduplicates All Platforms and reuses origin COGS in Shopify with missing SKU',async()=>{const f=fixture();for(const p of ['all','shopify','next29'] as const){const r=await f.run(p);assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.totals.USD.observed_order_value.value,'100');assert.equal(r.totals.USD.product_cogs.value,'20');}assert.equal(f.d.tracekit_product_cost_rules.length,1);});
test('partial fulfillment preserves original sale quantity and cost',async()=>{const f=fixture();f.s.raw_json.lineItems.nodes[0].quantity=1;f.retain(f.s,f.s.raw_json);assert.equal((await f.run('shopify')).totals.USD.product_cogs.value,'20');});
test('missing protected bytes withholds combined count and COGS without guessed mirrors',async()=>{const f=fixture();f.bytes.clear();const r=await f.run();assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.totals.USD.product_cogs.value,null);});
test('wrong retained reference fails closed',async()=>{const f=fixture();f.s.raw_json.lineItems.nodes[0].customAttributes[0].value='999';f.retain(f.s,f.s.raw_json);assert.equal((await f.run()).totals.USD.observed_order_value.value,null);});
test('explicit selected context does not consume NULL-owned historical sources',async()=>{const f=fixture();const r=await readFinancialSeries(f.session,{...f.opts,platform:'all',mode:'business_context'},f.db);assert.equal(r.totals.USD.order_count.value,null);assert.equal(f.byteReads.length,0);assert(!f.paths.some(p=>p.startsWith('commerce_evidence_records?')&&new URLSearchParams(p.split('?')[1]).has('source_object_id')));});
test('financial permission denial precedes reads',async()=>{const f=fixture();f.session.effectivePermissions=[];await assert.rejects(f.run);assert.equal(f.paths.length,0);});
test('product cost permission remains restricted',async()=>{const f=fixture();f.session.effectivePermissions=f.session.effectivePermissions.filter((x:string)=>x!=='product_costs.view');assert.equal((await f.run()).totals.USD.product_cogs.state,'restricted');});
test('foreign source metadata cannot certify mirror',async()=>{const f=fixture();f.d.commerce_evidence_records[1].provider_account_id='foreign';assert.equal((await f.run()).totals.USD.product_cogs.value,null);});
test('cost authority outage preserves canonical sale observations',async()=>{const f=fixture();f.d.tracekit_product_cost_rules=[];const r=await f.run();assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.totals.USD.product_cogs.value,null);});
test('Everflow obligations visible in both mirror views and once in All',async()=>{const f=fixture();f.d.everflow_conversion_events.push({id:'ev',organization_id:'org',account_id:'account',connection_id:'ef',provider_account_id:'ea',source_identity:'conv',conversion_id:'conv',order_id:'100',offer_id:'5',transaction_id:'tid',conversion_at:'2026-11-10T01:00:00Z',payload_hash:'a'.repeat(64),evidence_id:'efe',status:'approved',payout:'12',currency:'USD'});for(const p of ['all','shopify','next29'] as const)assert.equal((await f.run(p)).totals.USD.affiliate_commission_obligations.value,'-12');});
test('mirror-side refund cannot create double recognized expense',async()=>{const f=fixture();f.d.commerce_refund_events.push({id:'r',organization_id:'org',connection_id:'shop',provider_account_id:'sa',canonical_order_id:'sc',source_mapping_id:'sm',evidence_id:'re',provider_refund_id:'refund',amount:'10',currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});assert.equal((await f.run()).totals.USD.refund_amount.value,null);});
test('actual scoped writer fails closed on an occupied scoped key without adopting a foreign row', async () => {
  const ids = Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const [account, org, connection, provider, canonical, mapping, evidence] = ids;
  const row = {
    platform: 'next29', platform_order_id: 'next29:103533', provider_order_id: '103533',
    account_id: account, organization_id: org, workspace_id: org, connection_id: connection,
    provider_account_id: provider, canonical_order_id: canonical, source_mapping_id: mapping, evidence_id: evidence,
  };
  let posts = 0;
  let orderReads = 0;
  const request = async (path: string, init?: RequestInit) => {
    if (path.startsWith('commerce_source_mappings?')) {
      return [{
        id: mapping, organization_id: org, connection_id: connection, provider_account_id: provider,
        canonical_object_type: 'order', canonical_object_id: canonical,
        source_object_type: 'next29_order', source_object_id: '103533',
      }];
    }
    assert.match(path, /^platform_orders\?/);
    if (!init) {
      orderReads++;
      assert.match(path, new RegExp(`provider_order_id=eq.103533`));
      return [];
    }
    posts++;
    assert.equal(init.method, 'POST');
    assert.match(JSON.parse(String(init.body)).platform_order_id, /^next29:scoped:[a-f0-9]{64}$/);
    throw Object.assign(new Error('duplicate key'), { databaseCode: '23505' });
  };
  await assert.rejects(() => persistNext29Order(request, row), /evidence, ownership or identity conflict/);
  assert.equal(posts, 1);
  assert.equal(orderReads, 2);
});
test('independently qualified Shopify-origin costs remain separate',async()=>{const f=fixture(),s=f.s;s.gross_amount='50';Object.assign(s.raw_json,{sourceName:'web',app:{id:'gid://shopify/App/580111',name:'Online Store'}});s.raw_json.lineItems.nodes[0].sku='S';s.raw_json.lineItems.nodes[0].customAttributes=[];f.retain(s,s.raw_json);f.d.commerce_order_lines.push({id:'sl',organization_id:'org',connection_id:'shop',provider_account_id:'sa',canonical_order_id:'sc',provider_product_id:'sp',source_line_key:'gid://shopify/LineItem/300',evidence_id:'se',quantity:'2',currency:'USD',metadata:{provider_product_id:'gid://shopify/Product/400',provider_variant_id:'gid://shopify/ProductVariant/500',sku:'S'}});f.d.commerce_provider_products.push({id:'sp',organization_id:'org',connection_id:'shop',provider_account_id:'sa',provider_product_id:'gid://shopify/Product/400',title:'Web Product',evidence_id:'se',metadata:{provider:'shopify',package_quantity:1,shopify_variants:[{provider_variant_id:'gid://shopify/ProductVariant/500',sku:'S'}]}});f.d.tracekit_product_cost_rules.push({id:'sr',organization_id:'org',platform:'shopify',sku:'S',product_name:'Web Product',package_quantity:'1',package_cost:'7',shipping_cost:'0',currency:'USD',is_active:true,allow_unit_fallback:false});const r=await f.run();assert.equal(r.totals.USD.order_count.value,'2');assert.equal(r.totals.USD.product_cogs.value,'34');assert.equal(r.totals.USD.observed_order_value.value,'150');});
test('explicit zero originating cost remains a qualified zero',async()=>{const f=fixture();f.d.tracekit_product_cost_rules[0].package_cost='0';assert.equal((await f.run('shopify')).totals.USD.product_cogs.value,'0');});
test('contradictory mirror currency withholds combined totals',async()=>{const f=fixture();f.s.currency='EUR';assert.equal((await f.run()).totals.USD.order_count.value,'1');assert.equal((await f.run()).totals.EUR.order_count.value,null);});
function commission(f:ReturnType<typeof fixture>,orderId:string,tid:string,amount='12',identity='conv'){
 f.d.everflow_conversion_events.push({id:identity,organization_id:'org',account_id:'account',connection_id:'ef',provider_account_id:'ea',source_identity:identity,conversion_id:identity,order_id:orderId,offer_id:'5',transaction_id:tid,conversion_at:'2026-11-10T01:00:00Z',payload_hash:'a'.repeat(64),evidence_id:'efe',status:'approved',payout:amount,currency:'USD'});
}
function unresolved(f:ReturnType<typeof fixture>){f.s.raw_json.app.name='Unverified App';f.retain(f.s,f.s.raw_json);}
function expense(f:ReturnType<typeof fixture>,o:Row,type:string,amount:string,id:string){
 f.d.conversions.push({id,organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,canonical_order_id:o.canonical_order_id,evidence_id:id+'e',source_mapping_id:id+'m',source_event_id:id,parent_transaction_id:null,fee_type:type,idempotency_key:id,ledger_type:type,event_source:'provider',amount,currency:'USD',occurred_at:'2026-11-10T01:00:00Z',reconciliation_state:'reconciled',data_quality_state:'verified',meta:{movement:'expense'}});
 f.d.commerce_source_mappings.push({id:id+'m',organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,canonical_object_type:'order',canonical_object_id:o.canonical_order_id});
 f.d.commerce_evidence_records.push({id:id+'e',organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,payload_hash:'a'.repeat(64),deleted_at:null});
}
test('AMEND A unresolved Shopify exact order/transaction match is portfolio-only unattributed',async()=>{const f=fixture();unresolved(f);f.s.everflow_transaction_id='shop-tid';commission(f,f.s.provider_order_id,'shop-tid');const a=await f.run();assert.equal(a.totals.USD.affiliate_commission_obligations.value,'-12');assert(a.totals.USD.affiliate_commission_obligations.reasons.includes('includes_qualified_unattributed_everflow_obligations'));assert.equal((await f.run('shopify')).totals.USD.affiliate_commission_obligations.value,null);});
test('AMEND A independently proven Shopify origin retains commission visibility',async()=>{const f=fixture();Object.assign(f.s.raw_json,{sourceName:'web',app:{id:'gid://shopify/App/580111',name:'Online Store'}});f.s.raw_json.lineItems.nodes[0].customAttributes=[];f.s.everflow_transaction_id='shop-tid';f.retain(f.s,f.s.raw_json);commission(f,f.s.provider_order_id,'shop-tid');assert.equal((await f.run('shopify')).totals.USD.affiliate_commission_obligations.value,'-12');});
test('AMEND A duplicate unresolved obligations remain once in portfolio',async()=>{const f=fixture();unresolved(f);f.s.everflow_transaction_id='shop-tid';commission(f,f.s.provider_order_id,'shop-tid');f.d.everflow_conversion_events.push({...f.d.everflow_conversion_events[0],id:'copy'});assert.equal((await f.run()).totals.USD.affiliate_commission_obligations.value,'-12');});
test('AMEND B unresolved refund withholds total and preserves independently qualified observation',async()=>{const f=fixture();unresolved(f);for(const [o,id,amount]of [[f.n,'rn','5'],[f.s,'rs','7']] as const)f.d.commerce_refund_events.push({id,organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,canonical_order_id:o.canonical_order_id,source_mapping_id:o.source_mapping_id,evidence_id:id+'e',provider_refund_id:id,amount,currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});const r=await f.run();assert.equal(r.totals.USD.refund_amount.value,null);assert.equal(r.totals.USD.refund_amount.observedValue,'5');assert.equal(r.totals.USD.refund_count.value,null);assert.equal((await f.run('next29')).totals.USD.observed_order_value.value,'100');});
test('AMEND B unresolved fee withholds combined fees but preserves qualified fee subtotal and refund',async()=>{const f=fixture();unresolved(f);expense(f,f.n,'processor_fee','-2','fn');expense(f,f.s,'processor_fee','-3','fs');f.d.commerce_refund_events.push({id:'rn',organization_id:'org',connection_id:'next',provider_account_id:'na',canonical_order_id:'nc',source_mapping_id:'nm',evidence_id:'re',provider_refund_id:'rn',amount:'5',currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});const r=await f.run();assert.equal(r.totals.USD.merchant_fees.value,null);assert.equal(r.totals.USD.merchant_fees.observedValue,'-2');assert.equal(r.totals.USD.refund_amount.value,'5');});
test('AMEND B unresolved dispute withholds amount and count but preserves independent merchant fees',async()=>{const f=fixture();unresolved(f);expense(f,f.n,'processor_fee','-2','fn');expense(f,f.n,'chargeback','-10','dn');expense(f,f.s,'chargeback','-20','ds');const r=await f.run();assert.equal(r.totals.USD.chargeback_amount.value,null);assert.equal(r.totals.USD.chargeback_amount.observedValue,'-10');assert.equal(r.totals.USD.chargeback_count.value,null);assert.equal(r.totals.USD.merchant_fees.value,'-2');});
test('AMEND C 600 unrelated historical Shopify Orders cannot exhaust proof budget',async()=>{const f=fixture();for(let i=0;i<600;i++)f.d.platform_orders.push({...f.s,id:'h'+i,canonical_order_id:'hc'+i,provider_order_id:'gid://shopify/Order/'+(10000+i),evidence_id:'he'+i,source_mapping_id:'hm'+i,order_ts:'2026-01-01T00:00:00Z',raw_json:{lineItems:{nodes:[{customAttributes:[{key:'_external_reference',value:String(10000+i)}]}]}}});const r=await f.run();assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.totals.USD.product_cogs.value,'20');assert.equal(f.byteReads.length,2);assert.equal(f.paths.filter(p=>p.startsWith('commerce_evidence_records?')&&new URLSearchParams(p.split('?')[1]).has('source_object_id')).length,2);});
test('AMEND C commission in period retains originating sale/mirror proof outside sale window',async()=>{const f=fixture();f.n.order_ts=f.s.order_ts='2026-10-01T00:00:00Z';commission(f,'100','tid');const r=await f.run('shopify');assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.totals.USD.affiliate_commission_obligations.value,'-12');});
test('AMEND C unresolved out-of-period Shopify sale still qualifies in-period expense as unresolved',async()=>{const f=fixture();f.s.order_ts='2026-10-01T00:00:00Z';unresolved(f);expense(f,f.n,'processor_fee','-2','fn');expense(f,f.s,'processor_fee','-3','fs');const r=await f.run();assert.equal(r.totals.USD.order_count.value,'1');assert.equal(r.totals.USD.merchant_fees.value,null);assert.equal(r.totals.USD.merchant_fees.observedValue,'-2');});
test('AMEND C in-period refund on an older origin remains visible through verified Shopify mirror',async()=>{const f=fixture();f.n.order_ts=f.s.order_ts='2026-10-01T00:00:00Z';f.d.commerce_refund_events.push({id:'rn',organization_id:'org',connection_id:'next',provider_account_id:'na',canonical_order_id:'nc',source_mapping_id:'nm',evidence_id:'re',provider_refund_id:'rn',amount:'5',currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});assert.equal((await f.run('shopify')).totals.USD.refund_amount.value,'5');});
test('AMEND C delayed mirror outside sale window still uses originating sale recognition date',async()=>{const f=fixture();f.s.order_ts='2026-11-12T00:00:00Z';assert.equal((await f.run('shopify')).totals.USD.product_cogs.value,'20');});
test('AMEND C older canceled originating sale retains independently qualified current refund lineage',async()=>{const f=fixture();f.n.order_ts=f.s.order_ts='2026-10-01T00:00:00Z';f.n.status='canceled';f.d.commerce_refund_events.push({id:'rn',organization_id:'org',connection_id:'next',provider_account_id:'na',canonical_order_id:'nc',source_mapping_id:'nm',evidence_id:'re',provider_refund_id:'rn',amount:'5',currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});const r=await f.run();assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.totals.USD.refund_amount.value,'5');});
function addWowBoost(f:ReturnType<typeof fixture>){
 f.d.commerce_provider_connections.push({id:'wow',organization_id:'org',account_id:'account',provider:'wowboost'});f.d.commerce_provider_accounts.push({id:'wa',organization_id:'org',connection_id:'wow'});
 f.d.platform_orders.push({...f.n,id:'wow-order',canonical_order_id:'wc',provider_order_id:'wow-1',connection_id:'wow',provider_account_id:'wa',platform:'wowboost',evidence_id:'we',source_mapping_id:'wm',gross_amount:'25',raw_json:{id:'wow-1'}});
}
function nativeCanceledShopify(f:ReturnType<typeof fixture>){f.s.status='canceled';Object.assign(f.s.raw_json,{sourceName:'web',app:{id:'gid://shopify/App/580111',name:'Online Store'}});f.s.raw_json.lineItems.nodes[0].customAttributes=[];f.retain(f.s,f.s.raw_json);}
test('AMEND D unrelated supported WowBoost sale preserves commission amount and remains in commerce totals',async()=>{const f=fixture();commission(f,'100','tid');const before=await f.run();addWowBoost(f);const after=await f.run();assert.equal(before.totals.USD.affiliate_commission_obligations.value,'-12');assert.equal(after.totals.USD.affiliate_commission_obligations.value,'-12');assert.equal(after.totals.USD.order_count.value,'2');assert.equal(after.totals.USD.observed_order_value.value,'125');assert.equal((await f.run('shopify')).totals.USD.affiliate_commission_obligations.value,'-12');});
test('AMEND D WowBoost does not gain unsupported commission attribution',async()=>{const f=fixture();addWowBoost(f);const w=f.d.platform_orders.find(o=>o.platform==='wowboost')!;w.everflow_transaction_id='wow-tid';commission(f,'wow-1','wow-tid');const r=await f.run();assert.equal(r.totals.USD.affiliate_commission_obligations.value,'-12');assert(r.totals.USD.affiliate_commission_obligations.reasons.includes('includes_qualified_unattributed_everflow_obligations'));assert.equal((await f.run('shopify')).totals.USD.affiliate_commission_obligations.value,null);});
test('AMEND E canceled Shopify origin retains qualified current fee without sale recognition',async()=>{const f=fixture();nativeCanceledShopify(f);f.s.order_ts='2026-10-01T00:00:00Z';expense(f,f.s,'processor_fee','-3','fs');const all=await f.run();assert.equal(all.totals.USD.order_count.value,'1');assert.equal(all.totals.USD.merchant_fees.value,'-3');const shop=await f.run('shopify');assert.equal(shop.totals.USD.order_count.value,null);assert.equal(shop.totals.USD.merchant_fees.value,'-3');});
test('AMEND E canceled Shopify origin retains qualified refund without sale recognition',async()=>{const f=fixture();nativeCanceledShopify(f);f.d.commerce_refund_events.push({id:'rs',organization_id:'org',connection_id:'shop',provider_account_id:'sa',canonical_order_id:'sc',source_mapping_id:'sm',evidence_id:'re',provider_refund_id:'rs',amount:'7',currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});const r=await f.run('shopify');assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.totals.USD.refund_amount.value,'7');assert.equal(r.totals.USD.refund_count.value,'1');});
for(const type of ['processor_fee','chargeback'] as const)test(`AMEND E unresolved canceled Shopify ${type} withholds affected total and preserves observation`,async()=>{const f=fixture();f.s.status='canceled';unresolved(f);expense(f,f.n,type,'-2','fn');expense(f,f.s,type,'-3','fs');const r=await f.run();const key=type==='processor_fee'?'merchant_fees':'chargeback_amount';assert.equal(r.totals.USD[key].value,null);assert.equal(r.totals.USD[key].observedValue,'-2');assert.equal(r.totals.USD.order_count.value,'1');if(type==='chargeback')assert.equal(r.totals.USD.chargeback_count.value,null);});
test('AMEND E unresolved canceled Shopify refund preserves originating observation and withholds total',async()=>{const f=fixture();f.s.status='canceled';unresolved(f);for(const [o,id,amount]of [[f.n,'rn','5'],[f.s,'rs','7']] as const)f.d.commerce_refund_events.push({id,organization_id:'org',connection_id:o.connection_id,provider_account_id:o.provider_account_id,canonical_order_id:o.canonical_order_id,source_mapping_id:o.source_mapping_id,evidence_id:id+'e',provider_refund_id:id,amount,currency:'USD',occurred_at:'2026-11-10T01:00:00Z'});const r=await f.run();assert.equal(r.totals.USD.refund_amount.value,null);assert.equal(r.totals.USD.refund_amount.observedValue,'5');assert.equal(r.totals.USD.order_count.value,'1');});
test('AMEND E canceled Shopify financial mirror may require canceled Next29 parent without recognizing either sale',async()=>{const f=fixture();f.n.status=f.s.status='canceled';f.n.order_ts=f.s.order_ts='2026-10-01T00:00:00Z';expense(f,f.s,'processor_fee','-3','fs');const r=await f.run('shopify');assert.equal(r.totals.USD.order_count.value,null);assert.equal(r.totals.USD.merchant_fees.value,null);assert(r.totals.USD.merchant_fees.reasons.includes('mirror_financial_operation_lineage_unverified'));assert.equal(f.byteReads.length,2);assert.equal(f.paths.filter(p=>p.startsWith('commerce_evidence_records?')&&new URLSearchParams(p.split('?')[1]).has('source_object_id')).length,2);});
test('AMEND E canceled Shopify rows without financial events do not require proof reads',async()=>{const f=fixture();f.s.status='canceled';const r=await f.run();assert.equal(r.totals.USD.order_count.value,'1');assert.equal(f.byteReads.length,0);assert.equal(f.paths.filter(p=>p.startsWith('commerce_evidence_records?')&&new URLSearchParams(p.split('?')[1]).has('source_object_id')).length,0);});

test('AMEND E canceled Shopify fees follow event dates across both reporting windows',async()=>{
 const f=fixture();nativeCanceledShopify(f);
 for(const [id,amount,date] of [
  ['prior','-2','2026-11-09T23:59:59Z'],
  ['current','-3','2026-11-10T00:00:00Z'],
  ['outside','-9','2026-11-11T00:00:00Z'],
 ]){expense(f,f.s,'processor_fee',amount,id);f.d.conversions.at(-1)!.occurred_at=date;}
 const r=await f.run('shopify');
 assert.equal(r.previous.totals.USD.merchant_fees.value,'-2');
 assert.equal(r.totals.USD.merchant_fees.value,'-3');
 assert.equal(r.points.find(p=>p.currency==='USD'&&p.date==='2026-11-10T00:00:00.000Z')?.metrics.merchant_fees.value,'-3');
 assert.equal(r.totals.USD.observed_order_value.value,null);
});

test('AMEND E proven canceled Shopify origin with unresolved fee evidence withholds fees',async()=>{
 const f=fixture();nativeCanceledShopify(f);
 expense(f,f.n,'processor_fee','-2','fn');
 expense(f,f.s,'processor_fee','-3','fs');
 f.d.commerce_evidence_records=f.d.commerce_evidence_records.filter(e=>e.id!=='fse');
 const r=await f.run();
 assert.equal(r.totals.USD.merchant_fees.value,null);
 assert.equal(r.totals.USD.merchant_fees.observedValue,'-2');
 assert.equal(r.totals.USD.order_count.value,'1');
});

test('reserve classification keeps the qualified fee when a canceled Shopify mirror has a reserve', async () => {
  const f = fixture();
  f.s.status = 'canceled';
  expense(f, f.n, 'processor_fee', '-2', 'fn');
  expense(f, f.s, 'bank_fee', '-3', 'fs');
  f.d.conversions.at(-1)!.meta.movement = 'reserve';

  const report = await f.run();
  assert.equal(report.totals.USD.merchant_fees.value, '-2');
  assert.equal(report.totals.USD.order_count.value, '1');
});

test('reserve classification still withholds fees for an unresolved mirror expense', async () => {
  const f = fixture();
  f.s.status = 'canceled';
  unresolved(f);
  expense(f, f.n, 'processor_fee', '-2', 'fn');
  expense(f, f.s, 'bank_fee', '-3', 'fs');

  const { merchant_fees: fees } = (await f.run()).totals.USD;
  assert.equal(fees.value, null);
  assert.equal(fees.observedValue, '-2');
  assert(fees.reasons.includes('mirror_financial_operation_lineage_unverified'));
});

test('reserve classification does not recognize reserve-only activity as merchant fees', async () => {
  const f = fixture();
  f.s.status = 'canceled';
  expense(f, f.s, 'bank_fee', '-3', 'fs');
  f.d.conversions.at(-1)!.meta.movement = 'reserve';

  const { merchant_fees: fees } = (await f.run()).totals.USD;
  assert.equal(fees.value, null);
  assert.equal(fees.observedValue ?? null, null);
  assert(!fees.reasons.includes('mirror_financial_operation_lineage_unverified'));
});

test('reserve classification applies existing non-expense movement rules to both paths', async () => {
  const baseline = fixture();
  baseline.s.status = 'canceled';
  expense(baseline, baseline.n, 'processor_fee', '-2', 'qualified');
  const expected = (await baseline.run()).totals.USD.merchant_fees;

  const f = fixture();
  f.s.status = 'canceled';
  expense(f, f.n, 'processor_fee', '-2', 'qualified');
  for (const movement of ['reserve', 'payout', 'transfer']) {
    for (const [order, type] of [[f.n, 'processor_fee'], [f.s, 'chargeback_fee']] as const) {
      expense(f, order, type, '-3', order.id + movement);
      f.d.conversions.at(-1)!.meta.movement = movement;
    }
  }

  assert.deepEqual((await f.run()).totals.USD.merchant_fees, expected);
});

test('bounded proof reads overlap at most six and preserve input order despite completion order',async()=>{
 const f=fixture();
 for(let i=0;i<12;i++){
  const body={...structuredClone(f.s.raw_json),id:`gid://shopify/Order/native-${i}`,sourceName:'web',app:{id:'gid://shopify/App/580111',name:'Online Store'}};
  body.lineItems.nodes[0].customAttributes=[];
  const copy={...f.s,id:`native-${i}`,canonical_order_id:`native-c-${i}`,provider_order_id:body.id,evidence_id:`native-e-${i}`,source_mapping_id:`native-m-${i}`,raw_json:body};
  f.d.platform_orders.push(copy);f.retain(copy,body);
 }
 let active=0,max=0;const complete:string[]=[];
 const db={...f.db,evidenceStore:{getAuthorized:async(input:{storageReference:string})=>{
  active++;max=Math.max(max,active);
  await new Promise(resolve=>setTimeout(resolve,input.storageReference===f.d.commerce_evidence_records.find(e=>e.id==='native-e-0')?.storage_reference?25:2));
  const bytes=await f.db.evidenceStore.getAuthorized(input);active--;complete.push(input.storageReference);return bytes;
 }}};
 const result=await canonicalReportingComposition({...f.opts,organizationId:'org',accountId:'account',businessContextId:null},f.d.platform_orders,f.d.commerce_source_mappings,db,'all');
 assert(max>1);assert(max<=6);assert.equal(active,0);
 assert.deepEqual(result.sourceOnly.map(o=>o.id),Array.from({length:12},(_,i)=>`native-${i}`));
 assert.equal(result.proofs.length,1);assert.equal(result.unresolved.length,0);
 assert.equal(f.paths.filter(p=>p.startsWith('commerce_evidence_records?')&&p.includes('id=eq.ne&')).length,1);
});
test('concurrent duplicate fulfillment proofs invalidate the entire origin group and share origin reads',async()=>{
 const f=fixture();const copy={...f.s,id:'s2',canonical_order_id:'sc2',provider_order_id:'gid://shopify/Order/201',evidence_id:'se2',source_mapping_id:'sm2',raw_json:{...structuredClone(f.s.raw_json),id:'gid://shopify/Order/201'}};
 f.d.platform_orders.push(copy);f.retain(copy,copy.raw_json);
 const result=await canonicalReportingComposition({...f.opts,organizationId:'org',accountId:'account',businessContextId:null},f.d.platform_orders,f.d.commerce_source_mappings,f.db,'all');
 assert.equal(result.proofs.length,0);assert.deepEqual(result.unresolved.map(o=>o.id),['s2','s']);
 assert.equal(f.paths.filter(p=>p.startsWith('commerce_evidence_records?')&&p.includes('id=eq.ne&')).length,1);
 assert.equal((await f.run()).totals.USD.observed_order_value.value,null);
});
