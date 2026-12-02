import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
import { materializeSuccessor,successorDigest } from '../../scripts/prepare-financial-successor';
import { readSyntheticConfiguration,syntheticConfigurationSeal,financialCommitment,maximumSyntheticValidityMs,sealedSyntheticPolicy,type SyntheticFinancialAuthority } from '../../lib/mission-control/retained-financial-reconciliation';

/** Constructed-session snapshot fixture for regression testing ONLY, never authenticated native acceptance. */
export async function sealedNativeFinancialFixture(mode='stable') {
const root=process.env.TRACEKIT_LIFECYCLE_FIXTURE_ROOT??'/private/tmp/commerce-profit-lifecycle/validation';
const data=JSON.parse(readFileSync(join(root,'local-snapshot.json'),'utf8'));
if(mode==='zeroCost'||mode==='zeroProfit'||mode==='negativeProfit')for(const rule of data.tracekit_product_cost_rules) {
  rule.package_cost=mode==='negativeProfit'?'1000':'0';
  if(mode==='zeroProfit')rule.shipping_cost='71.0585';
}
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
const configuration=await readSyntheticConfiguration(org,all),seal=syntheticConfigurationSeal(configuration);
// This server-side test authorization is separate from the authored object and
// captured before any mismatch is injected. It is never a production entry.
const issuedAt=new Date().toISOString(),notAfter=new Date(Date.now()+31*86400000).toISOString();
const syntheticAuthority:SyntheticFinancialAuthority[]=predecessors.map((row:any)=>{
 const prior=JSON.parse(new TextDecoder().decode(byteIndex.get(row.storage_reference)!));
 return {schema:'synthetic_financial_authority_v1',authorityId:'mounted-'+row.id,datasetId:'accepted-synthetic-test-dataset',datasetKind:'synthetic',state:'approved',
 scope:prior.scope,policyId:sealedSyntheticPolicy,authorizedAt:issuedAt,notBefore:issuedAt,notAfter,
 sourceInventorySha256:financialCommitment(prior.inventory),configurationSha256:financialCommitment(seal),
 provisioning:{runUuid:'7723eef7-2d79-45fc-9fa6-0fbae45c7b45',receiptSha256:'fb7af3aad949e5c185707aa7b3afe04c33151bcb0f75887c009fa7df399c7459',nativeRowsSha256:prior.provenance.sealedNativeRowsSha256,storageManifestSha256:prior.provenance.sealedStorageManifestSha256},
 reviewReceiptSha256:'d'.repeat(64),verificationReceiptSha256:'e'.repeat(64),ownerAuthorizationSha256:'f'.repeat(64)};
});
const prepared=materializeSuccessor({predecessors,bytes:byteIndex,validityMs:maximumSyntheticValidityMs,configuration,syntheticAuthority});
overlay=prepared.records.map(record=>record.row);
const session:any={user:{id:'46c7a97e-4316-4f65-be3a-dbb8df321213',status:'active'},externalWorkosUserId:'user_01M8EXECPTB82Y17N84ZQ070BQ',
 membership:{id:'8f522e27-7db1-555a-9f0f-cf0dff25b658',userId:'46c7a97e-4316-4f65-be3a-dbb8df321213',accountId:account,organizationId:org,status:'active',role:'client-read-only'},activeOrganization:{id:org,accountId:account},activeAccount:{id:account},availableOrganizations:[{id:org}],effectivePermissions:['organizations.view','orders.view','orders.view_financials','financials.view','product_costs.view'],accessibleBusinessContexts:data.tracekit_business_contexts.map((row:any)=>({id:row.id,organizationId:org})),activeBusinessContextId:data.tracekit_business_contexts[0].id,permissionOverrides:[]};
const legacySession={authenticated:true,identity:{id:session.user.id,membership:{id:session.membership.id,accountId:account,role:'client-read-only',grants:[],denials:[]}},activeOrganizationId:org,activeBusinessContextId:session.activeBusinessContextId};
let costReads=0;
const readLog:Array<{table:string;packageCosts?:string[];shipping?:string[]}>=[];
const request=async(path:string,init?:RequestInit)=>{
 if(path.startsWith('rpc/')){assert.equal(path,'rpc/tracekit_product_costs_v1');assert.equal(JSON.parse(String(init?.body)).p_operation,'read');if(mode==='costAuthorityMissing')throw Error('Authority unavailable');return [authority];}
 assert.equal(init,undefined);let rows=await all(path);const table=path.split('?')[0];
 if(table==='tracekit_product_cost_rules') {
   costReads++;
   if((mode==='packageSwap'&&costReads===1)||mode==='persistentDrift')rows=rows.map((row:any)=>({...row,package_cost:'0.01'}));
   if(mode==='shippingSwap'&&costReads===1)rows=rows.map((row:any)=>({...row,shipping_cost:'0.01'}));
   readLog.push({table,packageCosts:rows.map((row:any)=>row.package_cost),shipping:rows.map((row:any)=>row.shipping_cost)});
 }
 if(mode==='lineSwap'&&table==='commerce_order_lines'&&!readLog.some(item=>item.table===table)){rows=rows.map((row:any)=>({...row,quantity:'2'}));readLog.push({table});}
 if(mode==='productSwap'&&table==='commerce_provider_products'&&!readLog.some(item=>item.table===table)){rows=rows.map((row:any)=>({...row,title:'changed'}));readLog.push({table});}
 const p=new URLSearchParams(path.split('?')[1]),offset=Number(p.get('offset')??0);return rows.slice(offset,offset+Number(p.get('limit')??1000));
};
const store={getAuthorized:async({storageReference}:any)=>{
 if(mode==='partialStorage'&&storageReference===prepared.records[0].row.storage_reference)return null;
 const bytes=prepared.objects.get(storageReference)??byteIndex.get(storageReference);if(!bytes)return null;
 const copy=new Uint8Array(bytes);if(mode==='uncertainStorage'&&storageReference===prepared.records[0].row.storage_reference)copy[0]^=1;return copy;
}};
return {data,org,account,session,legacySession,syntheticAuthority,prepared,configuration,all,store,readLog,request,count:async(path:string)=>filtered(path).rows.length};
}
