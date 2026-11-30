const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('typescript'),root=path.resolve(__dirname,'..');
function load(file,mocks){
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
  '@/lib/mission-control/aggregate-window':{},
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
