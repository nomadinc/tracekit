import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve,dirname,join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { createHash,randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { sealedNativeFinancialFixture } from './fixtures/sealed-native-financial-fixture';

// Mounted actual API/reader with explicitly constructed session/persistence.
// These are NOT authenticated native acceptance results.
async function mount(source:string,fixture:Awaited<ReturnType<typeof sealedNativeFinancialFixture>>) {
  (globalThis as any).__mountedLifecycleFixture=fixture;
  const registry=JSON.stringify(fixture.syntheticAuthority);
  process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_JSON=registry;
  process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_SHA256=createHash('sha256').update(registry).digest('hex');
  const compiled=await build({entryPoints:[resolve(source,'ui/app/api/mission-control/financial-series/route.ts')],tsconfig:resolve(source,'ui/tsconfig.json'),bundle:true,platform:'node',format:'cjs',write:false,packages:'external',plugins:[{name:'explicit-mounted-adapters',setup(plugin){
    plugin.onResolve({filter:/^server-only$/},()=>({path:'empty-server-marker',namespace:'mounted'}));
    plugin.onLoad({filter:/.*/,namespace:'mounted'},()=>({contents:'export {};'}));
    plugin.onLoad({filter:/identity\/application-session\.ts$/},()=>({contents:"export async function resolveApplicationSession(){const f=globalThis.__mountedLifecycleFixture;return {kind:'authenticated',session:f.session,legacySession:f.legacySession};}",loader:'ts'}));
    plugin.onLoad({filter:/commerce\/supabase-control-repository\.ts$/},()=>({contents:'export const commercePersistenceRequest=(...args)=>globalThis.__mountedLifecycleFixture.request(...args);export const commercePersistenceCount=(...args)=>globalThis.__mountedLifecycleFixture.count(...args);',loader:'ts'}));
    plugin.onLoad({filter:/commerce\/supabase-evidence-store-core\.ts$/},()=>({contents:'export class SupabaseCommerceEvidenceStore {getAuthorized(input){return globalThis.__mountedLifecycleFixture.store.getAuthorized(input)}}',loader:'ts'}));
  }}]});
  const bundle=join(mkdtempSync(join(tmpdir(),'financial-mounted-')),'route.cjs');writeFileSync(bundle,compiled.outputFiles[0].text,{flag:'wx'});
  const module=await import(pathToFileURL(bundle).href);
  const server=createServer(async(req,res)=>{
    try {const response=await module.GET(new Request('http://localhost'+req.url));res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());}
    catch(error){res.writeHead(500);res.end(String(error));}
  });
  await new Promise<void>((accept,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>accept());});
  const port=(server.address() as {port:number}).port;
  return {read:async()=>{
    const p=new URLSearchParams({from:'2026-10-30T00:00:00Z',to:'2026-11-29T00:00:00Z',mode:'authorized_organization_portfolio',granularity:'day',platform:'all',request_id:randomUUID()});
    const response=await fetch(`http://127.0.0.1:${port}/api/mission-control/financial-series?${p}`),body=await response.json();assert.equal(response.status,200,JSON.stringify(body));
    return body.result;
  },close:()=>new Promise<void>((accept,reject)=>server.close(error=>error?reject(error):accept()))};
}
const candidate=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
test('mounted amendment-base control reproduces exactly 2541.86 with initial 0.01 costs and two original seal reads',async()=>{
  const fixture=await sealedNativeFinancialFixture('packageSwap');
  const base=process.env.TRACEKIT_LIFECYCLE_AMENDMENT_BASE??'/private/tmp/commerce-profit-lifecycle/source';
  const app=await mount(base,fixture);
  try {
    const result=await app.read();assert.equal(result.totals.USD.commerce_profit.value,'2541.86');assert.equal(result.totals.USD.commerce_profit.qualification,'reconciled_commerce_scope');
    assert.equal(fixture.readLog.length,3);assert.ok(fixture.readLog[0].packageCosts!.every(value=>value==='0.01'));
    assert.deepEqual(fixture.readLog[1].packageCosts,fixture.readLog[2].packageCosts);assert.ok(fixture.readLog[1].packageCosts!.some(value=>value!=='0.01'));
  }finally{await app.close();}
});
for(const mode of ['packageSwap','shippingSwap','lineSwap','productSwap','persistentDrift','costAuthorityMissing','partialStorage','uncertainStorage'])test(`mounted corrected reader withholds affected profit: ${mode}`,async()=>{
  const fixture=await sealedNativeFinancialFixture(mode),app=await mount(candidate,fixture);
  try{const result=await app.read();assert.equal(result.totals.USD.commerce_profit.value,null);assert.equal(result.totals.USD.commerce_profit_margin.value,null);assert.equal(result.totals.USD.commerce_profit.state,'unavailable');}
  finally{await app.close();}
});
for(const mode of ['stable','zeroCost','zeroProfit','negativeProfit'])test(`mounted matching sealed calculation inputs retain ${mode}`,async()=>{
  const fixture=await sealedNativeFinancialFixture(mode),app=await mount(candidate,fixture);
  try {
    const result=await app.read(),metrics=result.totals.USD;
    assert.equal(metrics.commerce_profit.state,'qualified');assert.equal(metrics.commerce_profit.qualification,'reconciled_commerce_scope');
    if(mode==='stable'){assert.equal(metrics.commerce_profit.value,'1486.34');assert.equal(metrics.commerce_profit_margin.value,'47.540061');assert.equal(result.previous.totals.USD.commerce_profit.value,'1384.72');}
    if(mode==='zeroCost')assert.equal(metrics.product_cogs.value,'0');
    if(mode==='zeroProfit'){assert.equal(metrics.commerce_profit.value,'0');assert.equal(metrics.commerce_profit_margin.value,'0.000000');}
    if(mode==='negativeProfit')assert.equal(metrics.commerce_profit.value,'-45457.66');
  }finally{await app.close();}
});
