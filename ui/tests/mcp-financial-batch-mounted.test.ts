import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { ROLE_PERMISSIONS } from '../lib/identity/permissions';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../app/api/mcp/route.ts',import.meta.url));
const stubs: Record<string,string> = {
  'next/server': 'export const NextResponse = Response;',
  'server-only': '',
  '@/lib/identity/application-session': 'export const resolveApplicationSession = () => fixture.resolve();',
  '@/lib/identity/supabase-identity-repository': 'export class SupabaseIdentityTenancyRepository {}',
  '@/lib/mcp/bearer-auth': 'export const bearerToken=r=>r.headers.get("authorization")?.slice(7), mcpWwwAuthenticate=()=>"Bearer", verifyMcpBearerToken=()=>fixture.bearer;',
  '@/lib/mcp/external-session': 'export const resolveMcpExternalSession=()=>fixture.resolve().session;',
  '@/lib/mission-control/financial-series': 'export const readFinancialSeries=(...args)=>fixture.read(...args);',
  '@/lib/commerce/supabase-control-repository': 'export const commercePersistenceRequest=(path)=>fixture.persistence(path), commercePersistenceCount=()=>fixture.rows.length;',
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

async function setup(binding?: string | null) {
  const initial={
    user:{id:'user',status:'active'},externalWorkosUserId:'subject',role:'client-read-only',
    membership:{id:'member',organizationId:'org',accountId:null,status:'active',role:'client-read-only'},
    activeAccount:{id:'account'},activeOrganization:{id:'org',accountId:'account'},availableOrganizations:[{id:'org'}],
    activeBusinessContextId:'workspace',accessibleBusinessContexts:[{id:'workspace',organizationId:'org'}],
    assurance:{impersonated:false},effectivePermissions:[...ROLE_PERMISSIONS['client-read-only'],'orders.view_financials'],
    permissionOverrides:[{id:'allow',membershipId:'member',organizationId:'org',capability:'orders.view_financials',effect:'allow'}] as Array<Record<string,string>>,
  };
  let resolves=0,reads=0,snapshots=0;
  const fixture={
    current:structuredClone(initial) as typeof initial | null,
    bearer:{workosUserId:"subject",workosOrganizationId:binding}, mapping:"workos-org" as string|null, competing:false,
    fail:false, rows:[{id:'workspace',organization_id:'org',status:'active'}],sibling:Promise.withResolvers<object>(),
    onResolve:undefined as undefined | (()=>void), snapshotMismatch:false,
    resolve:()=>{resolves++;if(fixture.fail) throw Error('identity repository failed');
      const current = structuredClone(fixture.current);
      fixture.onResolve?.();
      return current ? {kind:'authenticated',session:current} : {kind:'anonymous'};},
    persistence:(path:string)=>{
      if(!path.startsWith('tracekit_organizations?'))return fixture.rows;
      snapshots++;
      const current=fixture.current!;
      const query = new URLSearchParams(path.split('?')[1]);
      const known = (key:string,id:string)=>query.get(key)?.includes(JSON.stringify(id));
      const contexts=fixture.rows.map(row=>({...row,account_id:'account'})).filter(row=>known('contexts.id',row.id));
      const access=current.accessibleBusinessContexts.map(row=>({id:'access-'+row.id,membership_id:'member',
        business_context_id:row.id,organization_id:row.organizationId,status:'active'}));
      const overrides=current.permissionOverrides.map((row,index)=>({id:row.id??'override-'+index,membership_id:'member',
        capability:row.capability,effect:row.effect,organization_id:row.organizationId}));
      return [{id:'org',workos_organization_id:fixture.mapping,status:'active',owning_account_id:'account',owner:{id:'account',status:'active'},
        contexts:fixture.snapshotMismatch?[]:contexts,
        extra_context:fixture.rows.filter(row=>!known('contexts.id',row.id)).slice(0,1), member:[{
          id:'member',user_id:current.user.id,organization_id:'org',account_id:null,status:'active',effective_from:'2026-01-01T00:00:00Z',effective_until:null,
          role:{role_key:current.role},subject:{id:current.user.id,workos_user_id:current.externalWorkosUserId,competing:query.has('member.subject.competing.limit') && fixture.competing?[{id:'other'}]:[],status:'active'},
          overrides:overrides.filter(row=>known('member.overrides.id',row.id)),
          extra_override:overrides.filter(row=>!known('member.overrides.id',row.id)).slice(0,1),
          access:access.filter(row=>known('member.access.business_context_id',row.business_context_id)),
          extra_access:access.filter(row=>!known('member.access.business_context_id',row.business_context_id)).slice(0,1),
        }]}];
    },
    read:()=>{reads++;return {currencies:['USD'],totals:{USD:{commerce_profit:{value:secret}}}};},
  };
  const module={exports:{} as {POST:(r:Request)=>Promise<Response>}};
  runInNewContext((await compiled).outputFiles[0].text,{module,exports:module.exports,require:createRequire(import.meta.url),
    fixture,Response,Request,URL,URLSearchParams,process,console});
  const request=(calls:unknown)=>module.exports.POST(new Request('http://localhost/api/mcp',{
    method:'POST',headers:{'content-type':'application/json',...(binding===undefined?{}:{authorization:'Bearer fixture'})},body:JSON.stringify(calls),
  }));
  const waiting=async(count:number)=>{
    for(let i=0;i<100 && (resolves<1+count || reads<count);i++) await new Promise(resolve=>setTimeout(resolve,1));
    assert.equal(reads,count); assert.equal(resolves,1+count);
    await new Promise(resolve=>setImmediate(resolve));
  };
  return {fixture,request,waiting,resolves:()=>resolves,snapshots:()=>snapshots};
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
    if(scenario==='portfolio') f.fixture.rows.push({id:'other',organization_id:'org',status:'active'});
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

for (const mutation of ['hidden_context','denial','access','inconsistent'] as const) {
  test('mounted coherent publication during final resolution: '+mutation,async()=>{
    const f=await setup();
    const pending=f.request([financial(1),financial(2),financial(3,'business_context'),call(4,'tracekit.list_customers')]);
    await f.waiting(3);
    f.fixture.onResolve=()=>{
      if(mutation==='hidden_context') f.fixture.rows.push({id:'hidden',organization_id:'org',status:'active'});
      if(mutation==='denial') f.fixture.current!.permissionOverrides.push({capability:'financials.view',effect:'deny',organizationId:'org'});
      if(mutation==='access') f.fixture.current!.accessibleBusinessContexts=[];
      if(mutation==='inconsistent') f.fixture.snapshotMismatch=true;
    };
    f.fixture.sibling.resolve({ok:true});
    const rows=await (await pending).json();
    assert(rows.slice(0,2).every((row:{result:{isError:boolean}})=>row.result.isError));
    assert(!JSON.stringify(rows.slice(0,2)).includes(secret));
    assert.equal(rows[2].result.isError,mutation!=='hidden_context');
    assert.deepEqual(rows[3].result.structuredContent,{ok:true});
    assert.equal(f.snapshots(),1);
  });
}

for (const scenario of ['valid','changed','removed','claimless','ambiguous','cookie'] as const) {
  test('mounted OAuth publication binding: '+scenario,async()=>{
    const f=await setup(scenario==='cookie'?undefined:scenario==='claimless'||scenario==='ambiguous'?null:'workos-org');
    const pending=f.request([financial(1),financial(2,'business_context'),call(3,'tracekit.list_customers')]);
    await f.waiting(2);
    f.fixture.onResolve=()=>{
      if(scenario==='changed') f.fixture.mapping='replacement';
      if(scenario==='removed'||scenario==='cookie') f.fixture.mapping=null;
      if(scenario==='ambiguous') f.fixture.competing=true;
    };
    f.fixture.sibling.resolve({ok:true});
    const rows=await (await pending).json();
    const denied=['changed','removed','ambiguous'].includes(scenario);
    for(const row of rows.slice(0,2)){
      if(denied) assert.deepEqual(row.result,{content:[{type:'text',text:'The requested resource is unavailable.'}],isError:true});
      else assert.equal(row.result.structuredContent.totals.USD.commerce_profit.value,secret);
    }
    assert.deepEqual(rows[2].result.structuredContent,{ok:true});
    assert.equal(f.snapshots(),1);
  });
}
