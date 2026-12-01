import assert from 'node:assert/strict';
import test from 'node:test';
import type { TraceKitSessionContext } from '../lib/identity/persistent-types';
import { createMcpFinancialSeries } from '../lib/mcp/financial-series';
import { handleTraceKitMcpMessage } from '../lib/mcp/protocol';
import type { TraceKitMcpReadService } from '../lib/mcp/read-service';
import type { FinancialSeries, Metric } from '../lib/mission-control/financial-series';

const accepted = {
  all:[['1486.34','47.540061'],['1384.72','45.490145']],
  next29:[['807.34','50.427233'],['611.37','41.364682']],
  shopify:[['718.52','44.407911'],['773.35','49.383780']],
} as const;
const scope = {from:'2026-10-30T00:00:00.000Z',to:'2026-11-29T00:00:00.000Z',
  mode:'authorized_organization_portfolio',granularity:'day',platform:'all',currency:'USD'};
function fixture() {
  const session = {
    user:{id:'user',status:'active'},externalWorkosUserId:'subject',role:'client-read-only',
    membership:{id:'member',organizationId:'demo',accountId:null,status:'active',role:'client-read-only'},
    activeAccount:{id:'account'},activeOrganization:{id:'demo',accountId:'account'},
    availableOrganizations:[{id:'demo'}],activeBusinessContextId:'workspace',
    accessibleBusinessContexts:[{id:'workspace',organizationId:'demo'}],assurance:{impersonated:false},
    effectivePermissions:['organizations.view','financials.view','orders.view','orders.view_financials','product_costs.view'],
    permissionOverrides:[],
  } as unknown as TraceKitSessionContext;
  const metric = (value:string|null,reason='') => ({value,state:value===null?'unavailable':'qualified',
    coverage:value===null?'observed_records_only':'qualified_complete_period',
    basis:'retained_qualified_evidence',qualification:value===null?undefined:'reconciled_commerce_scope',
    reasons:reason?[reason]:[]}) as Metric;
  const reports = (values:readonly string[]) => ({USD:{commerce_profit:metric(values[0]),commerce_profit_margin:metric(values[1]),
    net_profit:metric(null,'complete_financial_coverage_not_established'),affiliate_cash_paid:metric(null,'settlement_missing')}});
  let nextSession:TraceKitSessionContext|null = session;
  let rows = [{id:'workspace',organization_id:'demo',status:'active'}];
  let override: Record<string,Metric> = {};
  let reads = 0;
  const read = createMcpFinancialSeries(session,async()=>nextSession,async (caller, query) => {
    assert.equal(caller,session);
    assert.equal(query.canonicalReporting,true);
    reads++;
    const [current,previous] = accepted[query.platform!];
    const totals = reports(current);
    Object.assign(totals.USD,override);
    return {scope:{...query,organizationId:'demo'},currencies:['USD','GBP','EUR'],sourcePlatform:query.platform,
      sourcePlatforms:[query.platform],sourceCoverage:[{platform:query.platform,canonicalOrders:40}],
      timezone:'UTC',totals,previous:{from:'2026-09-30T00:00:00.000Z',to:query.from,totals:reports(previous)}} as unknown as FinancialSeries;
  }, {request:async()=>rows,count:async()=>rows.length},()=>Date.parse('2026-12-01T00:00:00Z'));
  const invoke = (args:Record<string,unknown>) => handleTraceKitMcpMessage({getFinancialSeries:read} as TraceKitMcpReadService,
    {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'tracekit.get_financial_series',arguments:args}});
  return {session,read,invoke,metric,reads:()=>reads,resolveAs:(caller:typeof nextSession)=>{nextSession=caller;},
    portfolio:(value:typeof rows)=>{rows=value;},values:(value:typeof override)=>{override=value;}};
}
test('all six accepted values traverse MCP without changing decimal strings or metric envelopes',async()=>{
  const f=fixture();
  for(const platform of Object.keys(accepted) as Array<keyof typeof accepted>){
    const reply=await f.invoke({...scope,platform});
    assert(reply && 'result' in reply);
    const result = reply.result as {structuredContent:Awaited<ReturnType<typeof f.read>>;isError:boolean};
    assert.equal(result.isError,false);
    const resultSeries = result.structuredContent;
    assert.equal(resultSeries.currency,'USD');
    assert.equal(resultSeries.sourcePlatform,platform);
    assert.equal(resultSeries.previous.to,scope.from);
    for(const [index,totals] of Array.from([resultSeries.totals,resultSeries.previous.totals].entries())){
      assert.equal(totals.USD.commerce_profit.value,accepted[platform][index][0]);
      assert.equal(totals.USD.commerce_profit_margin.value,accepted[platform][index][1]);
      assert.equal(totals.USD.commerce_profit.coverage,'qualified_complete_period');
      assert.equal(totals.USD.net_profit.value,null);
      assert.deepEqual(totals.USD.affiliate_cash_paid.reasons,['settlement_missing']);
    }
  }
});
test('preserves zero, negative, incomplete and expired input results verbatim', async()=>{
  const f=fixture();
  for(const [profit,margin,reason] of [['0',null,'zero_gross'],['-12.3400','-1.200000',''],
      [null,null,'incomplete_coverage'],[null,null,'evidence_expired']] as const){
    const metrics={commerce_profit:f.metric(profit,profit===null?reason:''),commerce_profit_margin:f.metric(margin,reason)};
    f.values(metrics);
    const current=(await f.read(scope)).totals.USD;
    assert.deepEqual(current.commerce_profit,metrics.commerce_profit);
    assert.deepEqual(current.commerce_profit_margin,metrics.commerce_profit_margin);
  }
  assert.equal((await f.read({...scope,currency:'GBP'})).currency,'GBP');
});
test('explicit denial, foreign identifiers, and unverified aggregate windows fail before read', async()=>{
  const f=fixture();
  await assert.rejects(f.read({...scope,organization_id:'other'}),/invalid_arguments/);
  await assert.rejects(f.read({...scope,to:'2026-11-31T00:00:00Z'}),/invalid_arguments/);
  await assert.rejects(f.read({...scope,currency:'XYZ'}),/invalid_arguments/);
  f.session.permissionOverrides=[{capability:'financials.view',effect:'deny',organizationId:'demo'}] as never;
  await assert.rejects(f.read(scope),/unavailable/);
  f.session.permissionOverrides=[];
  f.session.effectivePermissions=f.session.effectivePermissions.filter(permission=>permission!=='orders.view_financials');
  await assert.rejects(f.read(scope),/unavailable/);
  assert.equal(f.reads(),0);
});
test('revalidates tenancy, authorization and portfolio before disclosing the report', async()=>{
  const f=fixture();
  f.resolveAs(null);
  await assert.rejects(f.read({...scope,mode:'business_context'}),/unavailable/);
  f.resolveAs({...f.session,activeOrganization:{...f.session.activeOrganization!,id:'foreign'}});
  await assert.rejects(f.read(scope),/unavailable/);
  f.resolveAs(f.session);
  f.portfolio([{id:'another-workspace',organization_id:'demo',status:'active'}]);
  await assert.rejects(f.read(scope),/unavailable/);
});
