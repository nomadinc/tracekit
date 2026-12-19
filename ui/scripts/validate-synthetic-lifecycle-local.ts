/** Read-only snapshot of the existing local stack; successor objects stay on disk. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFinancialSeries } from '../lib/mission-control/financial-series';
import { prepareFinancialSuccessor, successorDigest } from './prepare-financial-successor';
import { financialInventoryDigest, maximumSyntheticValidityMs, readRetainedFinancialReconciliation } from '../lib/mission-control/retained-financial-reconciliation';

const root='/private/tmp/commerce-profit-lifecycle/validation';
const authorityPath=process.argv[2];
if(!authorityPath?.startsWith('/private/tmp/commerce-profit-lifecycle-amend/validation/'))throw Error('Explicit independently prepared LOCAL TEST authority file required; this snapshot driver cannot authorize itself');
const syntheticAuthority=JSON.parse(readFileSync(authorityPath,'utf8'));
const data=JSON.parse(readFileSync(join(root,'local-snapshot.json'),'utf8'));
const authority=JSON.parse(readFileSync(join(root,'local-db-read.json'),'utf8')).costAuthority;
assert.equal(authority.ok,true);
const originalDigest=successorDigest(readFileSync(join(root,'local-snapshot.json')));
const org='7814a3f6-2e02-53cc-b685-202f79804c21',account='d753499e-2827-51db-8dbc-205749b40429';
const byteIndex=new Map<string,Buffer>();
function walk(dir:string,relative='') {
  for(const name of readdirSync(dir,{withFileTypes:true})) {
    const path=join(dir,name.name),next=relative?relative+'/'+name.name:name.name;
    if(name.isDirectory())walk(path,next);else byteIndex.set('commerce-evidence/'+relative,readFileSync(path));
  }
}
walk(join(root,'retained'));
for(const row of data.commerce_evidence_records) {
  const bytes=byteIndex.get(row.storage_reference);assert.ok(bytes);assert.equal(bytes.length,Number(row.byte_size));assert.equal(successorDigest(bytes),row.payload_hash);
}
let overlay:any[]|null=null;
const value=(row:any,key:string)=>key.split('->').reduce((o,k)=>o?.[k.replace(/^>/,'')],row);
function filtered(path:string) {
  const [table,query]=path.split('?'),p=new URLSearchParams(query);
  let rows=(overlay && table==='commerce_evidence_records' ? [...data[table].filter((row:any)=>row.source_object_type!=='financial_reconciliation_v1'),...overlay] : data[table]??[]);
  for(const [key,condition] of p) {
    if(['select','order','offset','limit'].includes(key))continue;
    rows=rows.filter((row:any)=>{
      if(key==='or') {
        const terms=condition.slice(1,-1).split(',');
        assert.ok(terms.every(term=>/^[a-z_]+\.is\.null$/.test(term)));
        return terms.some(term=>row[term.split('.')[0]]===null);
      }
      const actual=value(row,key);
      if(condition==='not.is.null')return actual!=null;
      if(condition==='is.null')return actual===null;
      if(condition.startsWith('in.('))return condition.slice(4,-1).split(',').includes(String(actual));
      const dot=condition.indexOf('.'),operator=condition.slice(0,dot),expected=condition.slice(dot+1);
      if(operator==='eq')return String(actual)===expected;
      if(operator==='neq')return String(actual)!==expected;
      const a=/^\d{4}-\d\d-\d\dT/.test(String(actual))?Date.parse(actual):actual,b=/^\d{4}-\d\d-\d\dT/.test(expected)?Date.parse(expected):expected;
      if(operator==='gte')return a>=b;if(operator==='lt')return a<b;if(operator==='gt')return a>b;
      throw Error('Unsupported read filter '+key+' '+condition);
    });
  }
  return {rows,p};
}
async function all(path:string) {
  const {rows,p}=filtered(path),select=p.get('select');
  return rows.map((row:any)=>select && select!=='*'?Object.fromEntries(select.split(',').map(column=>{
    const [name,cast]=column.split('::');assert.ok(Object.hasOwn(row,name),'Missing local column '+name);
    return [name,cast==='text' && row[name]!=null?String(row[name]):row[name]];
  })):structuredClone(row));
}
const predecessors=await all(`commerce_evidence_records?organization_id=eq.${org}&source_object_type=eq.financial_reconciliation_v1&deleted_at=is.null&select=*`);
const candidateDirectory=join(root,'long-lived-'+Date.now());
const prepared=await prepareFinancialSuccessor({organizationId:org,accountId:account,output:candidateDirectory,predecessors,bytes:byteIndex,validityMs:maximumSyntheticValidityMs,longLived:true,syntheticAuthority,all});
overlay=prepared.records.map(record=>record.row);
const session:any={user:{id:'46c7a97e-4316-4f65-be3a-dbb8df321213',status:'active'},externalWorkosUserId:'user_01M8EXECPTB82Y17N84ZQ070BQ',
  membership:{id:'8f522e27-7db1-555a-9f0f-cf0dff25b658',userId:'46c7a97e-4316-4f65-be3a-dbb8df321213',accountId:account,organizationId:org,status:'active',role:'client-read-only'},
  activeOrganization:{id:org,accountId:account},activeAccount:{id:account},availableOrganizations:[{id:org}],
  effectivePermissions:['organizations.view','orders.view','orders.view_financials','financials.view','product_costs.view'],
  accessibleBusinessContexts:data.tracekit_business_contexts.map((row:any)=>({id:row.id,organizationId:org})),activeBusinessContextId:data.tracekit_business_contexts[0].id,permissionOverrides:[]};
const db={syntheticAuthority,count:async(path:string)=>filtered(path).rows.length,request:async(path:string,init?:RequestInit)=>{
  if(path.startsWith('rpc/')){assert.equal(path,'rpc/tracekit_product_costs_v1');assert.equal(JSON.parse(String(init?.body)).p_operation,'read');return [authority];}
  assert.equal(init,undefined);const rows=await all(path),p=new URLSearchParams(path.split('?')[1]),offset=Number(p.get('offset')??0);return rows.slice(offset,offset+Number(p.get('limit')??1000));
},evidenceStore:{getAuthorized:async({storageReference}:any)=>{const bytes=prepared.objects.get(storageReference)??byteIndex.get(storageReference);return bytes?new Uint8Array(bytes):null;}}};
const options={from:'2026-10-30T00:00:00Z',to:'2026-11-29T00:00:00Z',mode:'authorized_organization_portfolio' as const,granularity:'day' as const,canonicalReporting:true as const};
// Deliberately constructed snapshot regression; never authenticated acceptance.
const check=await readRetainedFinancialReconciliation({organizationId:org,accountId:account,connections:await all(`commerce_provider_connections?organization_id=eq.${org}&select=id,organization_id,account_id,provider,environment`),accounts:await all(`commerce_provider_accounts?organization_id=eq.${org}&select=id,organization_id,connection_id`),all,store:db.evidenceStore,now:Date.parse(prepared.authoredAt)+29*86400000,syntheticAuthority,calculationConfiguration:{commerce_order_lines:prepared.manifest.configurationSeal.commerce_order_lines,commerce_provider_products:prepared.manifest.configurationSeal.commerce_provider_products,tracekit_product_cost_rules:prepared.manifest.configurationSeal.tracekit_product_cost_rules}});await check.revalidate();
const expected:Record<string,string[][]>={all:[['1486.34','47.54'],['1384.72','45.49']],next29:[['807.34','50.43'],['611.37','41.36']],shopify:[['718.52','44.41'],['773.35','49.38']]};
const comparisons=[];
for(const platform of ['all','next29','shopify'] as const) {
  const started=performance.now(),result=await readFinancialSeries(session,{...options,platform},db,Date.parse(prepared.authoredAt)+29*86400000);
  writeFileSync(join(root,'latest-native-'+platform+'.json'),JSON.stringify(result,null,2));
  for(const [index,period] of ['current','previous'].entries()) {
    const totals=(index===0?result:result.previous).totals.USD,profit=totals.commerce_profit,margin=totals.commerce_profit_margin;
    assert.equal(Number(profit.value).toFixed(2),expected[platform][index][0],JSON.stringify(profit));assert.equal(Number(margin.value).toFixed(2),expected[platform][index][1]);
    assert.equal(profit.qualification,'reconciled_commerce_scope');
    comparisons.push({platform,period,profit:profit.value,margin:margin.value,expected:expected[platform][index],durationMs:performance.now()-started,pass:true});
  }
}
const expired=await readFinancialSeries(session,{...options,platform:'all'},db,Date.parse(prepared.expiresAt));
assert.equal(expired.totals.USD.commerce_profit.value,null);
const saved=data.tracekit_product_cost_rules[0].package_cost;data.tracekit_product_cost_rules[0].package_cost='999';
const drift=await readFinancialSeries(session,{...options,platform:'all'},db,Date.parse(prepared.authoredAt)+1);
assert.equal(drift.totals.USD.commerce_profit.value,null);data.tracekit_product_cost_rules[0].package_cost=saved;
assert.equal(originalDigest,successorDigest(readFileSync(join(root,'local-snapshot.json'))));
writeFileSync(join(root,'SNAPSHOT-READER-REGRESSION.json'),JSON.stringify({status:'PASS',authenticatedNative:false,snapshotReplay:true,constructedSession:true,method:'Reader regression over captured local PostgreSQL snapshot, local Storage byte copies and captured QA read-RPC result; successor overlay only',
  hostedAcceptance:false,productionMutations:0,localFixtureMutations:0,objectsByteVerified:data.commerce_evidence_records.length,comparisons,expiredWithholds:true,configurationDriftWithholds:true,snapshotSha256:originalDigest,
  candidateDirectory,activeMetadataBeforeDigest:financialInventoryDigest(predecessors),verifiedAt:new Date().toISOString()},null,2)+'\n');
console.log(JSON.stringify({status:'PASS',comparisons:comparisons.length,actualLocalRetainedObjects:data.commerce_evidence_records.length}));
