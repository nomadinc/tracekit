import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import {sealedNativeFinancialFixture} from './fixtures/sealed-native-financial-fixture';
import {financialSeriesWindowAllowed,missionControlAggregateWindow} from '../lib/mission-control/aggregate-window';

// Constructed-session integration regressions, never native acceptance receipts.
test('web and MCP retain the same accepted financial window guard',()=>{
 const web=readFileSync('app/api/mission-control/financial-series/route.ts','utf8');
 const mcp=readFileSync('lib/mcp/financial-series.ts','utf8');
 for(const source of [web,mcp])assert.match(source,/financialSeriesWindowAllowed/);
 const now=Date.parse('2026-12-02T04:00:00Z');
 for(const days of [1,7,30,90]){
  const window=missionControlAggregateWindow(new Date(now),days);
  const query={...window,granularity:days===1?'hour' as const:'day' as const};
  assert.equal(financialSeriesWindowAllowed(false,query,now),true);
  assert.equal(financialSeriesWindowAllowed(false,{...query,from:'2026-01-01T00:00:00Z'},now),false);
  assert.equal(financialSeriesWindowAllowed(false,query,now+3605000),false);
 }
});

for(const authorityMode of ['qualified','missing','mismatched'])test(`actual web/MCP adapters share release authority and reader: ${authorityMode}`,async()=>{
 const fixture=await sealedNativeFinancialFixture('stable');
 fixture.session.role='client-read-only';
 (globalThis as any).__integratedFinancialFixture=fixture;
 const json=JSON.stringify(fixture.syntheticAuthority);
 process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_JSON=authorityMode==='missing'?'':json;
 process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_SHA256=authorityMode==='mismatched'?'0'.repeat(64):createHash('sha256').update(json).digest('hex');
 const result=await build({stdin:{contents:`export {GET} from './app/api/mission-control/financial-series/route'; export {createTraceKitMcpReadService} from './lib/mcp/server';`,resolveDir:resolve('.'),sourcefile:'integration-entry.ts',loader:'ts'},tsconfig:resolve('tsconfig.json'),bundle:true,platform:'node',format:'cjs',write:false,packages:'external',plugins:[{name:'constructed-integration-persistence',setup(p){
  p.onResolve({filter:/^server-only$/},()=>({path:'server-marker',namespace:'fixture'}));
  p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export {};'}));
  p.onLoad({filter:/identity\/application-session\.ts$/},()=>({contents:`export async function resolveApplicationSession(){const f=globalThis.__integratedFinancialFixture;return {kind:'authenticated',session:f.session,legacySession:f.legacySession};}`,loader:'ts'}));
  p.onLoad({filter:/commerce\/supabase-control-repository\.ts$/},()=>({contents:`export const commercePersistenceRequest=(...a)=>globalThis.__integratedFinancialFixture.request(...a);export const commercePersistenceCount=(...a)=>globalThis.__integratedFinancialFixture.count(...a);`,loader:'ts'}));
  p.onLoad({filter:/commerce\/supabase-evidence-store-core\.ts$/},()=>({contents:`export class SupabaseCommerceEvidenceStore{getAuthorized(i){return globalThis.__integratedFinancialFixture.store.getAuthorized(i)}}`,loader:'ts'}));
  p.onLoad({filter:/identity\/supabase-identity-repository\.ts$/},()=>({contents:'export class SupabaseIdentityTenancyRepository{}',loader:'ts'}));
  p.onLoad({filter:/mcp\/(customer|order|journey)-repository\.ts$/},args=>({contents:`export const mcp${args.path.includes('customer-')?'Customer':args.path.includes('order-')?'Order':'Journey'}Repository={};`,loader:'ts'}));
  p.onLoad({filter:/mcp\/action-service\.ts$/},()=>({contents:'export class TraceKitMcpActionService{}',loader:'ts'}));
  p.onLoad({filter:/mcp\/read-service\.ts$/},()=>({contents:`export class TraceKitMcpReadService{constructor(s,r,c){this.financialSeries=c.financialSeries}}`,loader:'ts'}));
 }}]});
 const module={exports:{} as any};
 new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const api=module.exports;
 const service=api.createTraceKitMcpReadService(fixture.session,{resolveFinancialCaller:async()=>fixture.session});
 for(const platform of ['all','next29','shopify']){
  const query={from:'2026-10-30T00:00:00Z',to:'2026-11-29T00:00:00Z',mode:'authorized_organization_portfolio',granularity:'day',platform};
  const response=await api.GET(new Request('http://localhost/api/mission-control/financial-series?'+new URLSearchParams({...query,request_id:randomUUID()})));
  assert.equal(response.status,200);const web=(await response.json()).result;
  const {currency,...mcp}=await service.financialSeries({...query,currency:'USD'});
  assert.equal(currency,'USD');
  const canonical=(report:any)=>JSON.stringify(report,(key,value)=>key==='generatedAt'?undefined:value);
  assert.equal(canonical(mcp),canonical(web));
  for(const report of [web,web.previous]){
   assert.equal(report.totals.USD.commerce_profit.state,authorityMode==='qualified'?'qualified':'unavailable');
   if(authorityMode!=='qualified')assert.equal(report.totals.USD.commerce_profit.value,null);
  }
 }
 delete process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_JSON;
 delete process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_SHA256;
});
