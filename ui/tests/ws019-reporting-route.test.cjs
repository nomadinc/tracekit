const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('typescript'),root=path.resolve(__dirname,'..');
function load(file,mocks){
 if(file==='app/api/mission-control/financial-series/route.ts')mocks={
  '@/lib/mission-control/synthetic-financial-authority.server':{syntheticFinancialAuthorityFromRelease:()=>undefined},...mocks};
 const m={exports:{}};
 const js=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 vm.runInNewContext('(function(require,module,exports){'+js+'\n})',{URL,Response,performance,Date,Set,Map})(id=>{if(id in mocks)return mocks[id];throw Error(id);},m,m.exports);
 return m.exports;
}
test('report timing preserves RPC read transport and request-local source timings without identifiers',async()=>{
 const {ReportingTiming}=load('lib/mission-control/reporting-timing.ts',{}),calls=[];
 const init={method:'POST',body:JSON.stringify({p_operation:'read'})};
 const result={totals:{},points:[]};
 const {GET}=load('app/api/mission-control/financial-series/route.ts',{
  'server-only':{},
  '@/lib/identity/application-session':{resolveApplicationSession:async()=>({kind:'authenticated',legacySession:{},session:{}})},
  '@/lib/product-costs/profitability-owner':{profitabilityOwnerKey:()=> 'owner'},
  '@/lib/commerce/supabase-control-repository':{commercePersistenceRequest:async(...args)=>{calls.push(args);return [];},commercePersistenceCount:async()=>0},
  '@/lib/mission-control/financial-series':{readFinancialSeries:async(_session,_opts,db)=>{await db.request('rpc/tracekit_product_costs_v1',init);await db.request('commerce_evidence_records?id=eq.private-id');await db.evidenceStore.getAuthorized({organizationId:'private-org',storageReference:'private-reference'});return result;}},
  '@/lib/mission-control/persistent-context':{requireMissionControlFinancialAccess:()=>({full:true}),missionControlPortfolioSnapshot:()=> 'snapshot',revalidateMissionControlPortfolio:async()=>{}},
  '@/lib/mission-control/aggregate-window':{financialSeriesWindowAllowed:(full)=>full},
  '@/lib/mission-control/reporting-timing':{ReportingTiming},
  '@/lib/commerce/supabase-evidence-store-core':{SupabaseCommerceEvidenceStore:class{async getAuthorized(){return null;}}},
 });
 const p=new URLSearchParams({from:'2026-10-31T00:00:00.000Z',to:'2026-11-29T23:00:00.000Z',mode:'authorized_organization_portfolio',granularity:'day',platform:'all',request_id:'00000000-0000-4000-8000-000000000001'});
 const response=await GET(new Request('https://preview.invalid/api/mission-control/financial-series?'+p));
 assert.equal(response.status,200);assert.equal(calls[0][1],init);
 assert.deepEqual((await response.json()).result,result);
 const header=response.headers.get('server-timing');assert.match(header,/report_wall/);assert.match(header,/retained_storage_sum/);assert.match(header,/db_commerce_evidence_records/);assert.doesNotMatch(header,/private-/);
 assert.equal(new ReportingTiming().header(),'');
});

function scopeRoute({lost=false,denyWorkspace=false,transportFailure=false,incomplete=false,loseDuringRead=false,ownerDrift=false}={}){
 class AuthorizationDeniedError extends Error {}
 const session={user:{id:'actor',status:'active'},externalWorkosUserId:'workos',membership:{id:'member',accountId:'account',organizationId:'org'},activeAccount:{id:'account'},activeOrganization:{id:'org',accountId:'account'},activeBusinessContextId:'selected',accessibleBusinessContexts:[{id:'selected',organizationId:'org'},{id:'other',organizationId:'org'}],effectivePermissions:['organizations.view','financials.view','orders.view_financials','orders.view'],permissionOverrides:[]};
 if(lost)session.accessibleBusinessContexts.pop();
 if(denyWorkspace)session.permissionOverrides.push({capability:'financials.view',effect:'deny',organizationId:'org'});
 const context=load('lib/mission-control/persistent-context.ts',{'../identity/authorization-gateway':{AuthorizationDeniedError,requirePermission:(s,p)=>{if(!s.effectivePermissions.includes(p))throw new AuthorizationDeniedError();},requireOrganizationAccess:()=>{}}});
 let resolutions=0,reportReads=0;
 const persistence={count:async()=>{if(transportFailure)throw Error('database transport');return 2;},request:async()=>incomplete?[{id:'selected',organization_id:'org',status:'active'}]:[{id:'selected',organization_id:'org',status:'active'},{id:'other',organization_id:'org',status:'active'}]};
 const {ReportingTiming}=load('lib/mission-control/reporting-timing.ts',{});
 const {GET}=load('app/api/mission-control/financial-series/route.ts',{
  'server-only':{},
  '@/lib/identity/application-session':{resolveApplicationSession:async()=>{resolutions++;if(loseDuringRead&&resolutions>1)session.accessibleBusinessContexts=session.accessibleBusinessContexts.slice(0,1);return{kind:'authenticated',session,legacySession:{key:ownerDrift&&resolutions>1?'other-owner':'same-owner'}};}},
  '@/lib/product-costs/profitability-owner':{profitabilityOwnerKey:s=>s.key},
  '@/lib/commerce/supabase-control-repository':{commercePersistenceRequest:persistence.request,commercePersistenceCount:persistence.count},
  '@/lib/mission-control/financial-series':{readFinancialSeries:async(s,_options,db)=>{reportReads++;await context.requireMissionControlPortfolio(s,'org',db);return{totals:{},points:[]};}},
  '@/lib/mission-control/persistent-context':context,
  '@/lib/mission-control/aggregate-window':{financialSeriesWindowAllowed:(full)=>full},
  '@/lib/mission-control/reporting-timing':{ReportingTiming},
  '@/lib/commerce/supabase-evidence-store-core':{SupabaseCommerceEvidenceStore:class{}},
 });
 const requestId='00000000-0000-4000-8000-000000000001';
 const p=new URLSearchParams({from:'2026-10-31T00:00:00.000Z',to:'2026-11-29T23:00:00.000Z',mode:'authorized_organization_portfolio',granularity:'day',platform:'all',request_id:requestId});
 return{get:()=>GET(new Request('https://preview.invalid/api/mission-control/financial-series?'+p)),requestId,get reportReads(){return reportReads;}};
}
test('actual portfolio guards report nonselected context loss with unchanged owner and authorized workspace',async()=>{
 const h=scopeRoute({lost:true}),response=await h.get(),body=await response.json();
 assert.equal(response.status,403);assert.deepEqual(body,{ok:false,code:'financial_scope_denied',ownerKey:'same-owner',requestId:h.requestId,authorization:{workspace:true,portfolio:false}});
 assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(body.result,undefined);
});
test('post-read portfolio authorization loss discards the report and returns the fresh scope decision',async()=>{
 const response=await scopeRoute({loseDuringRead:true}).get(),body=await response.json();assert.equal(response.status,403);assert.equal(body.authorization.portfolio,false);assert.equal(body.authorization.workspace,true);assert.equal(body.result,undefined);
});
test('explicit workspace denial returns no recovery permission or financial result',async()=>{
 const h=scopeRoute({denyWorkspace:true}),response=await h.get(),body=await response.json();assert.equal(response.status,403);assert.deepEqual(body.authorization,{workspace:false,portfolio:false});assert.equal(h.reportReads,0);assert.equal(body.result,undefined);
});
for(const option of ['transportFailure','incomplete'])test(option+' is not reported as authorization loss',async()=>{
 const response=await scopeRoute({[option]:true}).get(),body=await response.json();assert.equal(response.status,404);assert.equal(body.code,undefined);assert.equal(body.authorization,undefined);
});
test('a changed owner cannot receive a scope decision bound to the previous owner',async()=>{
 const response=await scopeRoute({lost:true,ownerDrift:true}).get(),body=await response.json();assert.equal(response.status,404);assert.equal(body.authorization,undefined);
});
