import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../app/api/mcp/route.ts',import.meta.url));
const stubs: Record<string,string> = {
  'next/server': 'export const NextResponse = Response;',
  'server-only': '',
  '@/lib/identity/application-session': 'export const resolveApplicationSession = () => fixture.resolve();',
  '@/lib/identity/supabase-identity-repository': 'export class SupabaseIdentityTenancyRepository {}',
  '@/lib/mcp/bearer-auth': 'export const bearerToken=()=>null, mcpWwwAuthenticate=()=>"Bearer", verifyMcpBearerToken=()=>{throw Error("unexpected bearer");};',
  '@/lib/mcp/external-session': 'export const resolveMcpExternalSession=()=>{throw Error("unexpected external session");};',
  '@/lib/mission-control/financial-series': 'export const readFinancialSeries=(...args)=>fixture.read(...args);',
  '@/lib/commerce/supabase-control-repository': 'export const commercePersistenceRequest=()=>fixture.rows, commercePersistenceCount=()=>fixture.rows.length;',
  '@/lib/commerce/supabase-evidence-store-core': 'export class SupabaseCommerceEvidenceStore {}',
  './customer-repository': 'export const mcpCustomerRepository={};',
  './order-repository': 'export const mcpOrderRepository={};',
  './journey-repository': 'export const mcpJourneyRepository={};',
  './read-service': 'export class TraceKitMcpReadService {constructor(s,r,c){this.financial=c.financialSeries;} getFinancialSeries(args){return this.financial(args);} listCustomers(){return fixture.sibling.promise;}}',
  './action-service': 'export class TraceKitMcpActionService {}',
};
const compiled = build({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'runtime-boundaries',setup(b){
  b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'fixture'}:undefined);
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:stubs[a.path],loader:'js'}));
}}]});
const args={from:'2026-10-30T00:00:00.000Z',to:'2026-11-29T00:00:00.000Z',
  mode:'authorized_organization_portfolio',granularity:'day',platform:'all',currency:'USD'};
const call=(id:number,name:string,parameters={})=>({id,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:parameters}});
const financial=(id:number,mode=args.mode)=>call(id,'tracekit.get_financial_series',{...args,mode});
const secret='1486.340000000001';

async function setup() {
  const initial={
    user:{id:'user',status:'active'},externalWorkosUserId:'subject',role:'client-read-only',
    membership:{id:'member',organizationId:'org',accountId:null,status:'active',role:'client-read-only'},
    activeAccount:{id:'account'},activeOrganization:{id:'org',accountId:'account'},availableOrganizations:[{id:'org'}],
    activeBusinessContextId:'workspace',accessibleBusinessContexts:[{id:'workspace',organizationId:'org'}],
    assurance:{impersonated:false},effectivePermissions:['organizations.view','financials.view','orders.view_financials','orders.view'],
    permissionOverrides:[] as Array<Record<string,string>>,
  };
  let resolves=0,reads=0;
  const fixture={
    current:structuredClone(initial) as typeof initial | null,
    fail:false, rows:[{id:'workspace',organization_id:'org',status:'active'}],sibling:Promise.withResolvers<object>(),
    resolve:()=>{resolves++;if(fixture.fail) throw Error('identity repository failed');
      return fixture.current ? {kind:'authenticated',session:structuredClone(fixture.current)} : {kind:'anonymous'};},
    read:()=>{reads++;return {currencies:['USD'],totals:{USD:{commerce_profit:{value:secret}}}};},
  };
  const module={exports:{} as {POST:(r:Request)=>Promise<Response>}};
  runInNewContext((await compiled).outputFiles[0].text,{module,exports:module.exports,require:createRequire(import.meta.url),
    fixture,Response,Request,URL,URLSearchParams,process,console});
  const request=(calls:unknown)=>module.exports.POST(new Request('http://localhost/api/mcp',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(calls),
  }));
  const waiting=async(count:number)=>{
    for(let i=0;i<100 && (resolves<1+count || reads<count);i++) await new Promise(resolve=>setTimeout(resolve,1));
    assert.equal(reads,count); assert.equal(resolves,1+count);
    await new Promise(resolve=>setImmediate(resolve));
  };
  return {fixture,request,waiting,resolves:()=>resolves};
}

test('mounted delayed sibling cannot publish financial result after explicit denial', async()=>{
  const f=await setup();
  const pending=f.request([financial(1),call(2,'tracekit.list_customers')]);
  await f.waiting(1);
  f.fixture.current!.permissionOverrides=[{capability:'financials.view',effect:'deny',organizationId:'org'}];
  f.fixture.sibling.resolve({orders:'unchanged'});
  const raw=await (await pending).text();
  assert(!raw.includes(secret));
  const [report,sibling]=JSON.parse(raw);
  assert.deepEqual(report,{jsonrpc:'2.0',id:1,result:{content:[{type:'text',text:'The requested resource is unavailable.'}],isError:true}});
  assert.deepEqual(sibling.result.structuredContent,{orders:'unchanged'});
});

for(const scenario of ['identity','workspace','portfolio','resolve_failure','unchanged'] as const){
  test('mounted batch final checks: '+scenario,async()=>{
    const f=await setup();
    const pending=f.request([financial(1),financial(2,'business_context'),call(3,'tracekit.list_customers')]);
    await f.waiting(2);
    if(scenario==='identity') f.fixture.current!.user.id='other';
    if(scenario==='workspace'){
      f.fixture.current!.activeBusinessContextId='other';
      f.fixture.current!.accessibleBusinessContexts=[{id:'other',organizationId:'org'}];
    }
    if(scenario==='portfolio') f.fixture.rows=[{id:'other',organization_id:'org',status:'active'}];
    if(scenario==='resolve_failure') f.fixture.fail=true;
    f.fixture.sibling.resolve({ok:true});
    const rows=await (await pending).json();
    const expected=[scenario==='unchanged',scenario==='unchanged'||scenario==='portfolio'];
    for(const index of [0,1]){
      assert.equal(rows[index].result.isError,!expected[index]);
      if(expected[index]) assert.equal(rows[index].result.structuredContent.totals.USD.commerce_profit.value,secret);
      else assert(!JSON.stringify(rows[index]).includes(secret));
    }
    assert.equal(f.resolves(),4);
    assert.deepEqual(rows[2].result.structuredContent,{ok:true});
  });
}
test('mounted single-call financial denial keeps its sanitized behavior', async()=>{
  const f=await setup();
  f.fixture.current!.permissionOverrides=[{capability:'financials.view',effect:'deny',organizationId:'org'}];
  const result=await (await f.request(financial(1))).json();
  assert.equal(result.result.isError,true);
  assert(!JSON.stringify(result).includes(secret));
  assert.equal(f.resolves(),1);
});

test('multiple portfolio results share one final decision even with duplicate JSON-RPC IDs',async()=>{
  const f=await setup();
  const pending=f.request([financial(1),financial(1),call(2,'tracekit.list_customers')]);
  await f.waiting(2);
  f.fixture.current!.permissionOverrides=[{capability:'orders.view_financials',effect:'deny',organizationId:'org'}];
  f.fixture.sibling.resolve({ok:true});
  const rows=await (await pending).json();
  assert.equal(f.resolves(),4);
  assert(rows.slice(0,2).every((row:{result:{isError:boolean}})=>row.result.isError));
  assert(!JSON.stringify(rows).includes(secret));
  assert.deepEqual(rows[2].result.structuredContent,{ok:true});
});
