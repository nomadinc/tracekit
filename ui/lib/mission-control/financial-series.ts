import { financialContextOrderRelation } from "../commerce/context-publication-reader";
import { isStemLabsNext29Test, isStemLabsSalesScope, stemLabsSalesPolicy } from '../commerce/stem-labs-sales-policy';
import { coversProfitWindow, sourceWindow, verifyPrincipalHistory, type SourceWindow, type PrincipalRow, type ProfitStream } from './commerce-profit-coverage';
import { financialSourceAccounts } from './financial-source-applicability';
import { readRetainedFinancialReconciliation, linkedPrincipalHistory, syntheticConfigurationSeal, type CalculationConfigurationCommitment, type SyntheticFinancialAuthority } from './retained-financial-reconciliation';
import { commerceProfitDigest, profitInputs, qualifiedCommerceProfit, type ProfitInputs, type ProfitReceipt } from './commerce-profit';
import {canonicalReportingComposition} from './canonical-reporting-composition';
import { everflowObligations } from './everflow-obligations';
import { requireMissionControlFinancialAccess, requireMissionControlPortfolio } from './persistent-context';
import type { TraceKitSessionContext } from '../identity/persistent-types';
import { addAmounts, projectOrderCosts, type Scope } from '../../../shared/product-cost-profitability';
import { qualifyCostProducts, exactRatioPercent } from './financial-coverage';
import { retainedLineCoverage, type ProfitabilityPersistence } from '../product-costs/order-profitability';

type Row = Record<string, any>;
export const FINANCIAL_METRICS = ['observed_order_value','order_count','average_order_value','product_cogs','shipping_costs','gross_contribution','refund_amount','refund_count','affiliate_payouts','chargeback_amount','chargeback_count','merchant_fees','affiliate_commission_obligations','affiliate_cash_paid','contribution_margin','net_profit','commerce_profit','commerce_profit_margin'] as const;
export type MetricId = typeof FINANCIAL_METRICS[number];
export type Metric = { value: string | null; observedValue?: string | null; qualifiedRecords?:number; eligibleRecords?:number; state: 'partial' | 'unavailable' | 'restricted' | 'qualified'; basis: string; reasons: string[]; coverage: 'observed_records_only' | 'qualified_complete_period'; qualification?: 'estimated' | 'reconciled_commerce_scope' };
export type FinancialSeries = { scope: Scope; sourcePlatform: 'next29' | 'shopify' | 'all'; sourcePlatforms: string[]; sourceCoverage: Array<{platform:string;canonicalOrders:number;unqualifiedOrders:number|null;basis:'retained_inventory_not_period_coverage'}>; unsupportedCurrencies:string[]; evidenceCoverage: {refunds:{readAvailable:boolean;retained:number|null;qualified:number|null};ledger:{readAvailable:boolean;retained:number|null;qualified:number|null}}; timezone: 'UTC'; granularity: 'day' | 'hour'; generatedAt: string; consistency: 'independent_reads';
  currencies: string[]; totals: Record<string,Record<MetricId,Metric>>; points: Array<{date:string;currency:string;metrics:Record<MetricId,Metric>}>;
  previous: {from:string;to:string;totals:Record<string,Record<MetricId,Metric>>}; comparison: {state:'unavailable';reason:string}; excluded: {test:number;cancelled:number;unresolved:number} };
const money = (v: unknown): v is string => typeof v==='string' && /^-?\d{1,24}(?:\.\d{1,18})?$/.test(v);
const positive = (v: unknown): v is string => money(v) && !v.startsWith('-');
const integer = (v: unknown) => typeof v==='string'?v:Number.isSafeInteger(v)?String(v):'';
const unavailable = (reason:string):Metric => ({value:null,state:'unavailable',basis:'observed_records_only',reasons:[reason],coverage:'observed_records_only'});
const observed = (value:string,basis:string):Metric => ({value,state:'partial',basis,reasons:['provider_period_completeness_unverified'],coverage:'observed_records_only'});
function sum(values:string[],basis:string):Metric { const n=values.length ? addAmounts(values):null; return n===null?unavailable('no_qualified_observations'):observed(n,basis); }
// Display ratios are explicitly rounded half-up to 6 places; underlying sums remain exact.
export function exactAverage(amount:string,count:number):string|null {
  if(!positive(amount)||!Number.isSafeInteger(count)||count<=0)return null;
  const [w,f='']=amount.split('.'); const scale=BigInt('1'+'0'.repeat(f.length));
  const numerator=BigInt(w+f)*BigInt(1000000), denominator=scale*BigInt(count);
  const n=(numerator+denominator/BigInt(2))/denominator;
  return (n/BigInt(1000000)).toString()+'.'+(n%BigInt(1000000)).toString().padStart(6,'0');
}
export async function readFinancialSeries(session:TraceKitSessionContext,options:{from:string;to:string;mode:'business_context'|'authorized_organization_portfolio';granularity:'day'|'hour';platform?:'next29'|'shopify'|'all';canonicalReporting?:true},db:ProfitabilityPersistence & {evidenceStore?:Pick<import('../commerce/supabase-evidence-store-core').SupabaseCommerceEvidenceStore,'getAuthorized'>;syntheticAuthority?:readonly SyntheticFinancialAuthority[];measureStage?:<T>(name:string,read:()=>Promise<T>)=>Promise<T>},now=Date.now()):Promise<FinancialSeries> {
  const { organization, context, full } = requireMissionControlFinancialAccess(session,options.mode);
  const aggregateOnly = !full;
  const start=Date.parse(options.from),end=Date.parse(options.to),duration=end-start;
  if(!Number.isFinite(start)||!Number.isFinite(end)||duration<=0||duration>366*86400000||end>now||options.granularity==='hour'&&duration>2*86400000)throw Error('Invalid window');
  const from=new Date(start).toISOString(),to=new Date(end).toISOString(),prior=new Date(start-duration).toISOString();
  const org=organization.id;
  const scope: Scope = options.mode==='business_context'
    ? {organizationId:org,businessContextId:context.id,mode:'business_context',from,to}
    : {organizationId:org,businessContextId:null,mode:'authorized_organization_portfolio',from,to};
  if(scope.mode==='authorized_organization_portfolio')await requireMissionControlPortfolio(session,org,db);
  const requestedPlatform=options.platform??'next29';
  if(!['next29','shopify','all'].includes(requestedPlatform))throw Error('Unsupported source');
  const stemLabs = isStemLabsSalesScope(org, session.activeAccount.id);
  const fulfillmentOnly = stemLabs && requestedPlatform === 'shopify';
  // This tenant's All Platforms financial view is the Next29 sales view.
  // Keep the requested platform in the response for client scope validation.
  const sourcePlatform = stemLabs && !fulfillmentOnly ? stemLabsSalesPolicy.salesPlatform : requestedPlatform;
  const sourcePlatforms=fulfillmentOnly?[]:sourcePlatform==='all'?['next29','shopify','wowboost','checkoutchamp','commas']:[sourcePlatform];
  const composeSources = options.canonicalReporting && !stemLabs && sourcePlatform !== 'next29';
  const loadPlatforms=composeSources&&sourcePlatform==='shopify'?['next29','shopify']:sourcePlatforms;
  const platformFilter=composeSources&&sourcePlatform==='shopify'?'platform=in.(next29,shopify)':sourcePlatform==='all'?`platform=in.(${sourcePlatforms.join(',')})`:`platform=eq.${sourcePlatform}`;
  const of=`organization_id=eq.${encodeURIComponent(org)}`;
  async function all(path:string):Promise<Row[]> {
    const n=await db.count(path); if(!Number.isSafeInteger(n)||n<0||n>20000)throw Error('Incomplete read');
    const rows:Row[]=[];const seen=new Set<string>();
    for(let offset=0;offset<n;offset+=500){const page=await db.request(path+`&order=id.asc&limit=500&offset=${offset}`);
      if(page.length!==Math.min(500,n-offset))throw Error('Incomplete page');
      for(const r of page){if(!r.id||seen.has(String(r.id)))throw Error('Duplicate read');seen.add(String(r.id));rows.push(r);}}
    if(await db.count(path)!==n)throw Error('Read changed');return rows;
  }
  const orderRelation = scope.mode === 'business_context'
    ? await financialContextOrderRelation(db, org, scope.businessContextId!) : 'platform_orders';
  const contextFilter=scope.mode==='business_context'?`&business_context_id=eq.${encodeURIComponent(scope.businessContextId!)}`:'';
  const connections=await all(`commerce_provider_connections?${of}&account_id=eq.${encodeURIComponent(session.activeAccount.id)}&select=id,organization_id,account_id,provider,environment`);
  const accounts=await all(`commerce_provider_accounts?${of}&select=id,organization_id,connection_id`);
  if(connections.some(c=>c.organization_id!==org||c.account_id!==session.activeAccount.id)||accounts.some(a=>a.organization_id!==org))throw Error('Foreign provider scope');
  function bound(r:Row){return r.organization_id===org && connections.some(c=>c.id===r.connection_id)&&accounts.some(a=>a.id===r.provider_account_id&&a.connection_id===r.connection_id);}
  const orderSelect='id,canonical_order_id,organization_id,account_id,business_context_id,connection_id,provider_account_id,platform,order_ts,gross_amount::text,currency,evidence_id,source_mapping_id,provider_order_id,status,raw_json,raw';
  // Orders outside the sale cohort are also needed to validate refund/commission identity.
  const orders=fulfillmentOnly?[]:await all(`${orderRelation}?${of}${contextFilter}&canonical_order_id=not.is.null&${platformFilter}&select=${orderSelect},everflow_transaction_id`);
  if(orders.some(o=>!bound(o)||!connections.some(c=>c.id===o.connection_id&&c.provider===o.platform)||o.account_id!==session.activeAccount.id||!loadPlatforms.includes(o.platform)||scope.mode==='business_context'&&o.business_context_id!==scope.businessContextId))throw Error('Foreign order');
  const sourceCoverage=await Promise.all(sourcePlatforms.map(async platform=>({platform,basis:'retained_inventory_not_period_coverage' as const,canonicalOrders:orders.filter(o=>o.platform===platform).length,unqualifiedOrders:await db.count(orderRelation === 'tracekit_financial_published_orders'
    ? `tracekit_financial_publication_gaps?${of}${contextFilter}&platform=eq.${platform}`
    : `${orderRelation}?${of}${contextFilter}&platform=eq.${platform}&or=(canonical_order_id.is.null,evidence_id.is.null,source_mapping_id.is.null)`).catch(()=>null)})));
  const sourceIdentities=new Map<string,string>();for(const o of orders){
    if(!o.provider_order_id)throw Error('Missing provider identity');
    const key=JSON.stringify([o.platform,o.connection_id,o.provider_account_id,o.provider_order_id]);
    if(sourceIdentities.has(key))throw Error('Duplicate or contradictory source Order identity');sourceIdentities.set(key,o.canonical_order_id);
  }
  const canonical=new Map<string,Row>();for(const o of orders){if(!o.canonical_order_id)continue;if(canonical.has(o.canonical_order_id))throw Error('Ambiguous canonical identity');canonical.set(o.canonical_order_id,o);}
  let refundReadAvailable=true,ledgerReadAvailable=true;
  const refunds=await all(`commerce_refund_events?${of}&occurred_at=gte.${encodeURIComponent(prior)}&occurred_at=lt.${encodeURIComponent(to)}&select=id,organization_id,connection_id,provider_account_id,canonical_order_id,evidence_id,source_mapping_id,provider_refund_id,provider_payment_id,amount::text,currency,occurred_at`).catch(()=>{refundReadAvailable=false;return [] as Row[];});
  const ledger=await all(`conversions?${of}&occurred_at=gte.${encodeURIComponent(prior)}&occurred_at=lt.${encodeURIComponent(to)}&ledger_type=in.(sale,chargeback,chargeback_reversal,chargeback_fee,processor_fee,bank_fee)&select=id,organization_id,connection_id,provider_account_id,canonical_order_id,evidence_id,source_mapping_id,source_event_id,parent_transaction_id,fee_type,idempotency_key,ledger_type,event_source,amount::text,currency,occurred_at,reconciliation_state,data_quality_state,meta`).catch(()=>{ledgerReadAvailable=false;return [] as Row[];});
  const excluded={test:0,cancelled:0,unresolved:0};
  const isTestOrder = (order:Row) => stemLabs && order.platform === 'next29'
    ? isStemLabsNext29Test(order.raw_json ?? order.raw)
    : order.raw_json?.is_test === true || order.raw_json?.test === true;
  function eligible(o:Row){if(!o.canonical_order_id||!o.evidence_id||!o.source_mapping_id||!loadPlatforms.includes(o.platform)){excluded.unresolved++;return false;}
    if(isTestOrder(o)){excluded.test++;return false;}
    if(/cancel|void/i.test(o.status||'')){excluded.cancelled++;return false;}return true;}
  let cohort=orders.filter(o=>{const t=Date.parse(o.order_ts);return t>=start-duration&&t<end;}).filter(eligible);
  const eligibleIds=new Set(orders.filter(o=>o.canonical_order_id&&o.evidence_id&&o.source_mapping_id&&!isTestOrder(o)).map(o=>o.canonical_order_id));
  const validEvent=(e:Row)=>{const o=canonical.get(e.canonical_order_id);return bound(e)&&o&&eligibleIds.has(o.canonical_order_id)&&o.connection_id===e.connection_id&&o.provider_account_id===e.provider_account_id&&o.currency===e.currency&&!!e.evidence_id&&!!e.source_mapping_id;};
  // Verify exact lineage mapping before recognizing an event, never trust an org ID alone.
  const mappings=await all(`commerce_source_mappings?${of}&select=id,organization_id,connection_id,provider_account_id,canonical_object_id,canonical_object_type,source_object_id,source_object_type,state,payload_hash`).catch(()=>[] as Row[]);
  let commissionEvents:Row[]|null=null;
  if(!aggregateOnly&&!fulfillmentOnly)try{
    commissionEvents = await all(`everflow_conversion_events?${of}&account_id=eq.${encodeURIComponent(session.activeAccount.id)}&conversion_at=gte.${encodeURIComponent(prior)}&conversion_at=lt.${encodeURIComponent(to)}&select=id,organization_id,account_id,connection_id,provider_account_id,source_identity,conversion_id,transaction_id,order_id,offer_id,conversion_at,payload_hash,evidence_id,status,payout::text,currency`);
    if (commissionEvents.some(event => !bound(event) || event.account_id !== session.activeAccount.id || !connections.some(c => c.id === event.connection_id && c.provider === 'everflow'))) throw Error('Foreign Everflow scope');
  }catch{commissionEvents=null;}
  // These IDs plan proof work only; they do not certify commerce attribution.
  const eventOrderIds=new Set([...refunds,...ledger].filter(bound).map(e=>e.canonical_order_id));
  for(const event of commissionEvents??[])for(const o of orders){const raw=o.raw_json??o.raw;
    if(o.provider_order_id===event.order_id&&o.currency===event.currency&&(raw?.attribution?.metadata?.everflow_transaction_id??o.everflow_transaction_id)===event.transaction_id)eventOrderIds.add(o.canonical_order_id);
  }
  const compose=()=>canonicalReportingComposition({...scope,from:prior,accountId:session.activeAccount.id},orders,mappings,db,sourcePlatform as 'all'|'shopify',eventOrderIds);
  const composition=composeSources?await (db.measureStage?db.measureStage('canonical_proof_wall',compose):compose()):null;
  if(composition)cohort=composition.orders.filter(o=>{const t=Date.parse(o.order_ts);return t>=start-duration&&t<end;}).filter(eligible);
  const reportedIds=composition?new Set(composition.orders.map(o=>o.canonical_order_id)):null;
  const mapped=(e:Row)=>mappings.filter(m=>m.id===e.source_mapping_id&&bound(m)&&m.organization_id===e.organization_id&&m.connection_id===e.connection_id&&m.provider_account_id===e.provider_account_id&&m.canonical_object_type==='order'&&m.canonical_object_id===e.canonical_order_id).length===1;
  // A governed flag or evidence UUID alone does not establish emitting-account lineage.
  // Read retained evidence metadata independently; never require the gateway to be the commerce account.
  const ledgerEvidence: Row[] = [];
  const ledgerEvidenceIds = [...new Set(ledger.filter(bound).map(row => row.evidence_id)
    .filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)))];
  try {
    for (let offset = 0; offset < ledgerEvidenceIds.length; offset += 50) {
      const ids = ledgerEvidenceIds.slice(offset, offset + 50);
      ledgerEvidence.push(...await all(`commerce_evidence_records?${of}&id=in.(${ids.join(',')})&deleted_at=is.null&select=id,organization_id,connection_id,provider_account_id,payload_hash,deleted_at`));
    }
  } catch {
    // A partial proof read cannot qualify an emitter or certify coverage.
    ledgerEvidence.length = 0;
    ledgerReadAvailable = false;
  }
  const emitterEvidence=(e:Row)=>ledgerEvidence.filter(proof=>proof.id===e.evidence_id&&bound(proof)&&proof.organization_id===e.organization_id&&proof.connection_id===e.connection_id&&proof.provider_account_id===e.provider_account_id&&proof.deleted_at===null&&typeof proof.payload_hash==='string'&&/^[0-9a-f]{64}$/i.test(proof.payload_hash)).length===1;
  const unique=(rows:Row[],key:(r:Row)=>string)=>{const seen=new Map<string,string>();return rows.filter(r=>{const k=key(r),v=JSON.stringify([r.amount,r.currency,r.canonical_order_id,r.occurred_at]);if(seen.has(k)){if(seen.get(k)!==v)throw Error('Contradictory financial event');return false;}seen.set(k,v);return true;});};
  const qualifiedRefunds=refunds.filter(e=>(!reportedIds||reportedIds.has(e.canonical_order_id))&&validEvent(e)&&mapped(e)&&e.provider_refund_id&&positive(e.amount));
  const refundRows=unique(qualifiedRefunds,e=>JSON.stringify([e.connection_id,e.provider_account_id,e.provider_refund_id]));
  let commissionRows: ReturnType<typeof everflowObligations> | null = null;
  if (!aggregateOnly&&!fulfillmentOnly&&commissionEvents!==null) try {
    const events=commissionEvents;
    const commissionOrders = composition ? composition.orders.filter(o=>['next29','shopify'].includes(o.platform)) : sourcePlatform === 'next29' || !events.length ? orders : await all(`${orderRelation}?${of}${contextFilter}&canonical_order_id=not.is.null&platform=in.(next29,shopify)&select=${orderSelect},everflow_transaction_id`);
    if (events.length && commissionOrders.some(o => !bound(o) || o.account_id !== session.activeAccount.id ||
      !['next29','shopify'].includes(o.platform) || !connections.some(c => c.id === o.connection_id && c.provider === o.platform) ||
      (scope.mode === 'business_context' && o.business_context_id !== scope.businessContextId))) throw Error('Foreign commission Order');
    // Only an active Shopify source-order alias on the exact same canonical
    // sale can prove a mirror. Everflow's historical mapping is never consulted.
    const shopifyMirrors = new Set(mappings.filter(m => bound(m) &&
      connections.some(c => c.id === m.connection_id && c.provider === 'shopify') &&
      m.state === 'active' && m.source_object_type === 'order' && m.canonical_object_type === 'order' &&
      /^gid:\/\/shopify\/Order\/\d+$/.test(m.source_object_id ?? '') &&
      /^[0-9a-f]{64}$/i.test(m.payload_hash ?? '')).map(m => m.canonical_object_id));
    for(const id of Array.from(composition?.mirrorOriginIds??[]))shopifyMirrors.add(id);
    commissionRows = everflowObligations(events, stemLabs ? commissionOrders.filter(o=>!isTestOrder(o)) : commissionOrders, sourcePlatform,
      scope.mode === 'authorized_organization_portfolio', shopifyMirrors);
  } catch {
    // A failed source read must not turn into a smaller reported subtotal.
  }
  const feeEvent=(e:Row)=>['processor_fee','bank_fee','chargeback_fee'].includes(e.ledger_type);
  const nonExpenseFee=(e:Row)=>feeEvent(e)&&e.meta?.movement!=null&&e.meta.movement!=='expense';
  const qualifiedLedger=ledger.filter(e=>{
    const o=canonical.get(e.canonical_order_id);
    if(reportedIds&&!reportedIds.has(e.canonical_order_id))return false;
    const identity=bound(e)&&o&&eligibleIds.has(o.canonical_order_id)&&o.currency===e.currency;
    // Payment-provider fee/dispute observations may have a different connection from
    // commerce, but require their own scoped mapping to the exact canonical Order.
    if(nonExpenseFee(e))return false;
    return e.ledger_type!=='affiliate_payout'&&identity&&mapped(e)&&money(e.amount)&&e.reconciliation_state==='reconciled'&&e.data_quality_state==='verified'&&e.idempotency_key&&e.source_event_id&&emitterEvidence(e);
  });
  const ledgerRows=unique(qualifiedLedger,e=>JSON.stringify([e.connection_id,e.provider_account_id,e.source_event_id,e.ledger_type]));
  const unresolvedShopifyIds=new Set(composition?.unresolved.map(o=>o.canonical_order_id));
  const canceledShopifyIds=new Set(composition?.sourceOnly.filter(o=>/cancel|void/i.test(o.status??'')).map(o=>o.canonical_order_id));
  const unresolvedCanceledEvent=(e:Row)=>{
    const o=canonical.get(e.canonical_order_id);
    return canceledShopifyIds.has(e.canonical_order_id)&&bound(e)&&o?.currency===e.currency;
  };
  // Check event qualification before deduplication so a duplicate observation
  // does not count as missing evidence for a canceled Shopify origin.
  const missingCanceledRefunds=new Set(refunds.filter(e=>{
    const o=canonical.get(e.canonical_order_id);
    return unresolvedCanceledEvent(e)&&o?.connection_id===e.connection_id&&o?.provider_account_id===e.provider_account_id;
  }));
  const missingCanceledLedger=new Set(ledger.filter(e=>unresolvedCanceledEvent(e)&&!nonExpenseFee(e)));
  for(const e of qualifiedRefunds)missingCanceledRefunds.delete(e);
  for(const e of qualifiedLedger)missingCanceledLedger.delete(e);
  const unresolvedCanceledRefunds=Array.from(missingCanceledRefunds);
  const unresolvedCanceledLedger=Array.from(missingCanceledLedger);
  // Counts share the report's exact authorized canonical Order set. An org-wide
  // event read with unresolved/out-of-selection lineage cannot disclose org totals.
  const countScoped=(e:Row)=>bound(e)&&canonical.has(e.canonical_order_id);
  const evidenceCoverage=(rows:Row[],qualified:Row[],readAvailable:boolean)=>{
    const established=readAvailable&&rows.every(countScoped);
    return {readAvailable,retained:established?rows.length:null,qualified:established?qualified.filter(countScoped).length:null};
  };
  let costs=new Map<string,ReturnType<typeof projectOrderCosts>>();
  let calculationConfiguration:CalculationConfigurationCommitment|undefined;
  if(!aggregateOnly&&session.effectivePermissions.includes('product_costs.view')){ try {
    const catalog=await db.request('rpc/tracekit_product_costs_v1',{method:'POST',body:JSON.stringify({p_operation:'read',p_actor:session.user.id,p_identity:session.externalWorkosUserId,p_membership:session.membership.id,p_organization:org,p_rows:[],p_correlation:session.correlationId})});
    if(catalog.length!==1||catalog[0].ok!==true||catalog[0].organizationId!==org||!Array.isArray(catalog[0].rules))throw Error('Cost authority unavailable');
    // Own the exact rows consumed below. Later independent reads cannot replace
    // the inputs used for this calculation, including configured outbound shipping.
    const lines=structuredClone(await all(`commerce_order_lines?${of}&select=id,organization_id,canonical_order_id,connection_id,provider_account_id,provider_product_id,evidence_id,source_line_key,quantity::text,currency,metadata`));
    const products=structuredClone(await all(`commerce_provider_products?${of}&select=id,organization_id,connection_id,provider_account_id,provider_product_id,title,evidence_id,metadata`));
    const rules=structuredClone(await all(`tracekit_product_cost_rules?${of}&select=id::text,organization_id,platform,sku,product_name,package_quantity::text,package_cost::text,shipping_cost::text,shipping_basis,currency,is_active,allow_unit_fallback`));
    if([...lines,...products,...rules].some(r=>r.organization_id!==org))throw Error('Foreign cost evidence');
    if(JSON.stringify(catalog[0].rules.map((r:Row)=>String(r.id)).sort())!==JSON.stringify(rules.map(r=>String(r.id)).sort()))throw Error('Cost rules changed');
    const {productRows,projectedLines}=qualifyCostProducts(products,lines,connections);
    const ruleRows=rules.map(r=>({id:r.id,organizationId:r.organization_id,platform:r.platform==='29next'?'next29':r.platform,sku:r.sku,productName:r.product_name,packageQuantity:integer(r.package_quantity),packageCost:money(r.package_cost)?r.package_cost:null,shippingCost:money(r.shipping_cost)?r.shipping_cost:null,currency:r.currency,active:r.is_active===true,allowUnitFallback:r.allow_unit_fallback===true,shippingBasis:r.shipping_basis==='per_order'?('per_order' as const):null}));
    for(const o of cohort){const ls=projectedLines.filter(l=>l.canonical_order_id===o.canonical_order_id);costs.set(o.canonical_order_id,projectOrderCosts({...scope,from:prior},{id:o.canonical_order_id,organizationId:org,businessContextId:o.business_context_id,connectionId:o.connection_id,providerAccountId:o.provider_account_id,platform:o.platform,occurredAt:o.order_ts,gross:money(o.gross_amount)?o.gross_amount:null,currency:o.currency},ls.map(l=>({id:l.id,orderId:l.canonical_order_id,organizationId:l.organization_id,connectionId:l.connection_id,providerAccountId:l.provider_account_id,productId:l.provider_product_id,quantity:integer(l.quantity),evidenceId:l.evidence_id,currency:l.currency})),productRows,ruleRows,retainedLineCoverage(o,ls)));}
    calculationConfiguration=syntheticConfigurationSeal({commerce_order_lines:lines,commerce_provider_products:products,tracekit_product_cost_rules:rules}) as CalculationConfigurationCommitment;
  } catch { costs=new Map(); } }
  const dispute = (row:Row) => row.ledger_type === 'chargeback' || row.ledger_type === 'chargeback_reversal';
  const sourceWindows: SourceWindow[] = [];
  const principalHistory = new Map<string, PrincipalRow[]>();
  let revalidateReconciliation: (()=>Promise<void>) | null = null;
  if (!aggregateOnly && !fulfillmentOnly && options.canonicalReporting && session.effectivePermissions.includes('product_costs.view')) {
    try {
      const retained = await readRetainedFinancialReconciliation({organizationId:org,accountId:session.activeAccount.id,
        connections,accounts,all,store:db.evidenceStore,now,calculationConfiguration,syntheticAuthority:db.syntheticAuthority});
      sourceWindows.push(...retained.windows);
      revalidateReconciliation=retained.revalidate;
      const applicable = financialSourceAccounts(connections, accounts, loadPlatforms);
      const relevantIds = new Set([...applicable.moneySources, ...applicable.affiliates].map(account => account.connection_id));
      const relevantConnections = connections.filter(connection => relevantIds.has(connection.id));
      if (relevantConnections.length && relevantConnections.every(connection => /^[a-f0-9-]{36}$/i.test(connection.id))) {
        const windows = await all(`commerce_sync_runs?${of}&connection_id=in.(${relevantConnections.map(row => row.id).join(',')})&status=eq.completed&metadata->financial_source_window_v1=not.is.null&metadata->financial_source_window_v1->>from=lt.${encodeURIComponent(to)}&metadata->financial_source_window_v1->>to=gt.${encodeURIComponent(prior)}&select=id,organization_id,connection_id,provider_account_id,status,records_failed,completed_at,metadata`);
        for (const row of windows) {
          const window = bound(row) ? sourceWindow(row) : null;
          if (window) sourceWindows.push(window);
        }
      }
      if (sourceWindows.length) {
        const targets = new Set([...refundRows,...ledgerRows.filter(dispute)].map(row => row.canonical_order_id));
        for (const id of targets) {
          if (!/^[a-f0-9-]{36}$/i.test(id)) continue;
          const target = canonical.get(id);
          if (!target) continue;
          const filter = `${of}&canonical_order_id=eq.${id}&occurred_at=lt.${encodeURIComponent(to)}&currency=eq.${encodeURIComponent(target.currency)}`;
          const [adjustments, events] = await Promise.all([
            all(`commerce_refund_events?${filter}&select=id,organization_id,canonical_order_id,connection_id,provider_account_id,currency,occurred_at,provider_refund_id,provider_payment_id,source_mapping_id,evidence_id,amount::text`),
            all(`conversions?${filter}&ledger_type=in.(sale,chargeback,chargeback_reversal)&select=id,organization_id,canonical_order_id,connection_id,provider_account_id,currency,occurred_at,source_event_id,parent_transaction_id,source_mapping_id,evidence_id,ledger_type,reconciliation_state,data_quality_state,idempotency_key,amount::text`),
          ]);
          const references = [...new Set([...adjustments,...events].map(row => row.evidence_id))];
          if (!references.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id))) continue;
          const proofs = references.length ? await all(`commerce_evidence_records?${of}&id=in.(${references.join(',')})&deleted_at=is.null&select=id,organization_id,connection_id,provider_account_id,payload_hash`) : [];
          const proven = (row:Row) => mapped(row) && proofs.some(proof => proof.id === row.evidence_id && bound(proof) &&
            proof.connection_id === row.connection_id && proof.provider_account_id === row.provider_account_id &&
            /^[a-f0-9]{64}$/i.test(proof.payload_hash));
          if (adjustments.some(row => !validEvent(row) || !positive(row.amount) || !proven(row)) ||
              events.some(row => !bound(row) || !proven(row) || row.reconciliation_state !== 'reconciled' ||
                row.data_quality_state !== 'verified' || !row.idempotency_key || !money(row.amount) ||
                (row.ledger_type === 'chargeback' ? !row.amount.startsWith('-') : row.amount.startsWith('-')))) continue;
          const identity = (row:Row) => ({canonical_order_id:id,connection_id:row.connection_id,provider_account_id:row.provider_account_id,
            currency:row.currency,occurred_at:row.occurred_at});
          const nativeHistory:PrincipalRow[] = [
            ...adjustments.map(row => ({...identity(row),operation:row.provider_refund_id,parent:row.provider_payment_id,kind:'refund' as const,amount:row.amount})),
            ...events.map(row => ({...identity(row),operation:row.source_event_id,parent:row.parent_transaction_id,
              kind:row.ledger_type === 'sale' ? 'capture' as const : row.ledger_type === 'chargeback' ? 'dispute' as const : 'reversal' as const,
              amount:row.amount.startsWith('-') ? row.amount.slice(1) : row.amount})),
          ];
          const supplemented = (retained.histories.get(id) ?? []).filter(row=>Date.parse(row.occurred_at)<end);
          const linked=linkedPrincipalHistory(nativeHistory,supplemented);
          if(linked)principalHistory.set(id,linked);
        }
      }
    } catch { sourceWindows.length = 0; }
  }
  const currencies=['USD','GBP','EUR'];
  function metrics(a:number,b:number,currency:string):Record<MetricId,Metric>{
    const inWindow=(r:Row,key:string)=>r.currency===currency&&Date.parse(r[key])>=a&&Date.parse(r[key])<b;
    const os=cohort.filter(o=>inWindow(o,'order_ts')),rs=refundRows.filter(r=>inWindow(r,'occurred_at')),ls=ledgerRows.filter(r=>inWindow(r,'occurred_at'));
    const result=Object.fromEntries(FINANCIAL_METRICS.map(k=>[k,unavailable('qualified_source_unavailable')])) as Record<MetricId,Metric>;
    result.order_count=os.length?observed(String(os.length),'eligible_canonical_orders'):unavailable('empty_retained_cohort_not_certified_zero');
    result.observed_order_value=os.every(o=>positive(o.gross_amount))?sum(os.map(o=>o.gross_amount),'order_consideration_including_source_tax_and_shipping'):unavailable('missing_order_amount');
    const av=result.observed_order_value.value===null?null:exactAverage(result.observed_order_value.value,os.length);result.average_order_value=av===null?unavailable('denominator_unavailable'):observed(av,'same_retained_order_cohort_rounded_6dp');
    for(const [id,field] of [['product_cogs','cogs'],['shipping_costs','shipping'],['gross_contribution','grossContribution']] as const){const values=os.map(o=>costs.get(o.canonical_order_id)?.[field].amount);const known=values.filter((v):v is string=>v!=null);result[id]=values.length&&values.every((v):v is string=>v!=null)?sum(values,'configured_costs_current_at_read'):{...unavailable('incomplete_cost_or_shipping_evidence'),observedValue:known.length?addAmounts(known):null,qualifiedRecords:known.length,eligibleRecords:os.length};}
    if(!session.effectivePermissions.includes('product_costs.view'))for(const id of ['product_cogs','shipping_costs','gross_contribution'] as const)result[id]={...unavailable('restricted'),state:'restricted'};
    result.refund_amount=sum(rs.map(r=>r.amount),'canonical_refund_occurrence');result.refund_count=rs.length?observed(String(rs.length),'distinct_refund_occurrences'):unavailable('refund_coverage_unverified');
    const commissions = commissionRows?.filter(r=>inWindow(r,'occurred_at'));
    result.affiliate_payouts=commissions
      ?sum(commissions.map(r=>r.amount),'everflow_current_approved_by_conversion_date')
      :unavailable('everflow_obligations_unverified');
    if (commissions?.some(r=>!r.attributed)) result.affiliate_payouts.reasons.push('includes_qualified_unattributed_everflow_obligations');
    result.chargeback_amount=sum(ls.filter(r=>r.ledger_type==='chargeback'||r.ledger_type==='chargeback_reversal').map(r=>r.amount),'signed_dispute_principal_and_reversals');
    const disputes=ls.filter(r=>r.ledger_type==='chargeback');result.chargeback_count=disputes.length?observed(String(disputes.length),'distinct_governed_chargeback_operations'):unavailable('dispute_coverage_unverified');
    result.merchant_fees=sum(ls.filter(r=>r.ledger_type==='processor_fee'||r.ledger_type==='bank_fee'||r.ledger_type==='chargeback_fee').map(r=>r.amount),'actual_governed_fee_ledger_not_settlement_transfers');
    // Mutable, overlapping views have no coordinated disclosure budget.
    // Publish counts only until monetary release is safe across all views.
    if(aggregateOnly)for(const id of FINANCIAL_METRICS){
      if(id!=='order_count'&&id!=='refund_count'&&id!=='chargeback_count')result[id]=unavailable('aggregate_disclosure_unverified');
    }
    result.affiliate_commission_obligations={...result.affiliate_payouts,basis:'everflow_current_approved_by_conversion_date_not_cash_paid'};
    result.affiliate_cash_paid=unavailable('authoritative_paid_settlement_link_unavailable');
    const margin=result.gross_contribution.value!==null&&result.observed_order_value.value!==null?exactRatioPercent(result.gross_contribution.value,result.observed_order_value.value):null;
    result.contribution_margin=margin===null?unavailable('contribution_or_denominator_unavailable'):observed(margin,'gross_contribution_over_same_observed_order_value_6dp_not_net_margin');
    if(aggregateOnly)for(const id of ['affiliate_commission_obligations','affiliate_cash_paid','contribution_margin'] as const)result[id]=unavailable('aggregate_disclosure_unverified');
    if(composition){
      const unknown=composition.unresolved.some(o=>!/cancel|void/i.test(o.status??'')&&inWindow(o,'order_ts'));
      if(unknown)for(const id of ['order_count','observed_order_value','average_order_value','product_cogs','shipping_costs','gross_contribution','contribution_margin'] as const){const current=result[id];if(current.state==='restricted')continue;result[id]={...unavailable('unresolved_economic_sale_identity'),observedValue:current.value??current.observedValue??null,qualifiedRecords:current.qualifiedRecords??(current.value!==null?os.length:0)};}
      const mirrorEvent=(e:Row)=>bound(e)&&(composition.fulfillmentOrderIds.has(e.canonical_order_id)||unresolvedShopifyIds.has(e.canonical_order_id))&&inWindow(e,'occurred_at');
      const disputeEvent=(e:Row)=>['chargeback','chargeback_reversal'].includes(e.ledger_type);
      const withhold=(ids:MetricId[],reason:string)=>{
        for(const id of ids)result[id]={...unavailable(reason),observedValue:result[id].value??result[id].observedValue??null};
      };
      if(refunds.some(mirrorEvent))withhold(['refund_amount','refund_count'],'mirror_refund_operation_lineage_unverified');
      if(ledger.some(e=>feeEvent(e)&&!nonExpenseFee(e)&&mirrorEvent(e)))withhold(['merchant_fees'],'mirror_financial_operation_lineage_unverified');
      if(ledger.some(e=>mirrorEvent(e)&&disputeEvent(e)))withhold(['chargeback_amount','chargeback_count'],'mirror_financial_operation_lineage_unverified');
      if(unresolvedCanceledRefunds.some(e=>inWindow(e,'occurred_at')))withhold(['refund_amount','refund_count'],'canceled_order_refund_evidence_unverified');
      if(unresolvedCanceledLedger.some(e=>inWindow(e,'occurred_at')&&feeEvent(e)))withhold(['merchant_fees'],'canceled_order_financial_evidence_unverified');
      if(unresolvedCanceledLedger.some(e=>inWindow(e,'occurred_at')&&disputeEvent(e)))withhold(['chargeback_amount','chargeback_count'],'canceled_order_financial_evidence_unverified');
    }
    const profitScope = {organizationId:org,businessContextId:scope.businessContextId,mode:options.mode,platform:sourcePlatform,currency,
      from:new Date(a).toISOString(),to:new Date(b).toISOString()};
    const expense = (value:string|null) => value === null ? null : value.startsWith('-') ? value.slice(1) : '-' + value;
    // Ignore operations positively identified as belonging to an excluded platform.
    // An unknown owner stays in the gap check.
    const mayAffectScope = (row:Row) => {
      const order = canonical.get(row.canonical_order_id);
      if (order && reportedIds && !reportedIds.has(order.canonical_order_id))
        return unresolvedShopifyIds.has(order.canonical_order_id) || canceledShopifyIds.has(order.canonical_order_id) ||
          !!composition?.fulfillmentOrderIds.has(order.canonical_order_id);
      if (order || sourcePlatform !== 'next29') return true;
      const provider = connections.find(connection => connection.id === row.connection_id)?.provider;
      return provider !== 'shopify' && provider !== 'wowboost' && provider !== 'checkoutchamp' && provider !== 'commas';
    };
    const empty = new Set<'refund_amount'|'chargeback_amount'>();
    if (!refunds.some(row => inWindow(row,'occurred_at') && mayAffectScope(row))) empty.add('refund_amount');
    if (!ledger.some(row => inWindow(row,'occurred_at') && mayAffectScope(row) && dispute(row))) empty.add('chargeback_amount');
    const affected = new Set([...rs,...ls.filter(dispute)].map(row => row.canonical_order_id));
    let principalFrom = Infinity;
    for (const id of affected) {
      const history = principalHistory.get(id);
      const basis = history && history.some(row => row.kind !== 'capture') ? verifyPrincipalHistory(history) : null;
      if (basis === null || [...rs,...ls.filter(dispute)].some(row => row.canonical_order_id === id &&
        !history?.some(operation => operation.operation === (row.provider_refund_id ?? row.source_event_id) &&
          operation.connection_id === row.connection_id && operation.provider_account_id === row.provider_account_id &&
          Date.parse(operation.occurred_at) === Date.parse(row.occurred_at) &&
          addAmounts([operation.amount]) === addAmounts([String(row.amount).replace(/^-/,'')]) &&
          operation.kind === (row.provider_refund_id ? 'refund' : row.ledger_type === 'chargeback' ? 'dispute' : 'reversal')))) {
        principalFrom = NaN; break;
      }
      principalFrom = Math.min(principalFrom,basis);
    }
    const { commerce, affiliates, moneySources, ambiguous } = financialSourceAccounts(connections, accounts, loadPlatforms);
    const streamCovered = (stream:ProfitStream, sources:Row[]) => sources.length > 0 && sources.every(account =>
      coversProfitWindow(sourceWindows,{stream,connectionId:account.connection_id,providerAccountId:account.id},currency,a,b,now,
        (stream === 'refunds' || stream === 'disputes') && Number.isFinite(principalFrom) ? principalFrom : undefined));
    const complete = !ambiguous && sourceWindows.length > 0 && !aggregateOnly && refundReadAvailable && ledgerReadAvailable &&
      commissionRows !== null && session.effectivePermissions.includes('product_costs.view') && !excluded.unresolved &&
      sourceCoverage.every(source => source.unqualifiedOrders === 0) && !Number.isNaN(principalFrom) &&
      !ledger.some(row => inWindow(row,'occurred_at') && mayAffectScope(row) && (feeEvent(row) || dispute(row)) &&
        !nonExpenseFee(row) && !qualifiedLedger.includes(row)) &&
      !refunds.some(row => inWindow(row,'occurred_at') && mayAffectScope(row) && !qualifiedRefunds.includes(row)) &&
      streamCovered('sales',commerce) && streamCovered('refunds',moneySources) && streamCovered('disputes',moneySources) &&
      streamCovered('processing_fees',moneySources) && streamCovered('affiliate_obligations',affiliates);
    const profitFacts = Object.fromEntries(profitInputs.map(key => [key,
      key === 'merchant_fees' ?
        (result.merchant_fees.reasons.includes('no_qualified_observations') && complete ? '0' :
          result.merchant_fees.value === null ? null :
          expense(addAmounts(ls.filter(row => row.ledger_type === 'processor_fee').map(row => row.amount)))) :
      key === 'affiliate_commission_obligations' && complete && commissions?.length === 0 ? '0' :
      key === 'affiliate_commission_obligations' || key === 'chargeback_amount' ? expense(result[key].value) : result[key].value])) as ProfitInputs;
    const cohortSha256 = complete ? commerceProfitDigest([[...os], [...rs], [...ls]]) : '';
    const proof: ProfitReceipt = {
      scope:profitScope,basis:'gross_before_adjustments',coverage:'complete',principal:'non_overlapping',feeBasis:'actual',
      provenanceSha256:commerceProfitDigest([sourceWindows.map(window => [window])]),
      cohortSha256,inputs:Object.fromEntries(profitInputs.map(key => [key,profitFacts[key] ?? (empty.has(key as 'refund_amount'|'chargeback_amount') ? '0' : null)])) as ProfitReceipt['inputs'],
      certifiedEmpty:[...empty],
    };
    const qualified = complete ? qualifiedCommerceProfit(profitScope,profitFacts,[proof],cohortSha256,empty) : null;
    const profitMetric = (value:string):Metric => ({
      value,state:'qualified',coverage:'qualified_complete_period',basis:'gross_before_adjustments_less_qualified_commerce_expenses',
      reasons:[],qualification:qualified!.qualification,
    });
    const missingProfit = aggregateOnly ? 'aggregate_disclosure_unverified' : 'commerce_profit_qualification_unavailable';
    result.commerce_profit=qualified ? profitMetric(qualified.amount) : unavailable(missingProfit);
    result.commerce_profit_margin=qualified?.margin != null ? profitMetric(qualified.margin) :
      unavailable(qualified ? 'zero_or_unavailable_gross_sales' : missingProfit);
    result.net_profit=unavailable('complete_financial_coverage_not_established');return result;
  }
  if(revalidateReconciliation)try{await revalidateReconciliation();}catch{sourceWindows.length=0;principalHistory.clear();}
  const totals=Object.fromEntries(currencies.map(c=>[c,metrics(start,end,c)])),previous=Object.fromEntries(currencies.map(c=>[c,metrics(start-duration,start,c)]));
  const step=options.granularity==='hour'?3600000:86400000,points:FinancialSeries['points']=[];
  for(let t=Math.floor(start/step)*step;t<end;t+=step)for(const c of currencies)points.push({date:new Date(t).toISOString(),currency:c,metrics:metrics(Math.max(t,start),Math.min(t+step,end),c)});
  return {scope,sourcePlatform:requestedPlatform,sourcePlatforms,sourceCoverage,unsupportedCurrencies:Array.from(new Set(cohort.map(o=>o.currency).filter(c=>!currencies.includes(c)))),evidenceCoverage:{refunds:evidenceCoverage(refunds,refundRows,refundReadAvailable),ledger:evidenceCoverage(ledger,ledgerRows,ledgerReadAvailable)},timezone:'UTC',granularity:options.granularity,generatedAt:new Date(now).toISOString(),consistency:'independent_reads',currencies,totals,points,previous:{from:prior,to:from,totals:previous},comparison:{state:'unavailable',reason:'Equivalent windows returned; provider completeness and historical configured costs are not certified. Percentage changes withheld.'},excluded};
}
