/** Exact synthetic demo target. GET-only; no execution or renewal entry point. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addAmounts } from '../../shared/product-cost-profitability';
import { supabaseAuthHeaders } from '../lib/commerce/supabase-auth';
import { prepareFinancialSuccessor, successorDigest } from './prepare-financial-successor';

const org='7814a3f6-2e02-53cc-b685-202f79804c21',account='d753499e-2827-51db-8dbc-205749b40429';
const origin='https://uoeosoiegatlqtzemsfv.supabase.co';
const originalRoot='/private/tmp/ws021-production-run-7723eef7-2d79-45fc-9fa6-0fbae45c7b45/accepted';
const predecessorRoot='/private/tmp/commerce-profit-storage-20261201T185528Z/prepared';
const nativeBytes=readFileSync(join(originalRoot,'native-rows.json'));
if(successorDigest(nativeBytes)!=='4ee55493d723ca497477209cc60f7f9acf69068c395b7d16f4f5f973dd926e62' ||
  successorDigest(readFileSync('/private/tmp/COMMERCE-PROFIT-PRODUCTION-PROMOTION-PASS.zip'))!=='f15289acb624c0dfc2361c606193824e069fa2affe0ae266ddfe302d873b9237' ||
  successorDigest(readFileSync(join(predecessorRoot,'production-supplement-manifest.json')))!=='f39965553249942e0bcb9062da19c4aedfa3dc4192b6f88acf6644c00a323ef9')throw Error('Accepted package custody mismatch');
const output=process.argv[2];if(!output?.startsWith('/private/tmp/commerce-profit-lifecycle/continuity-'))throw Error('Fresh isolated preparation directory required');
// Read one existing credential in process. Never serialize or print its value.
const env=readFileSync('/Users/nomadm/Projects/tracekit/ui/.env.local','utf8');
const entry=env.split('\n').find(line=>line.startsWith('SUPABASE_SERVICE_ROLE_KEY='));
const key=entry?.slice(entry.indexOf('=')+1).trim().replace(/^['"]|['"]$/g,'');
if(!key)throw Error('Existing read credential unavailable');
const headers=supabaseAuthHeaders(key),requests:any[]=[];
async function get(path:string) {
  const start=performance.now();
  const response=await fetch(origin+path,{method:'GET',headers:{...headers,Prefer:'count=exact'},signal:AbortSignal.timeout(30000)});
  requests.push({path,durationMs:performance.now()-start,status:response.status});return response;
}
const all=async(path:string)=>{
  const response=await get('/rest/v1/'+path+'&limit=1000');if(!response.ok)throw Error('Read-only target request failed '+response.status);
  const rows=await response.json(),total=Number(response.headers.get('content-range')?.split('/')[1]);
  if(!Array.isArray(rows)||rows.length>=1000||!Number.isSafeInteger(total)||rows.length!==total)throw Error('Incomplete target inventory');return rows;
};
const bucket=await get('/storage/v1/bucket/commerce-evidence');if(!bucket.ok||(await bucket.json()).public!==false)throw Error('Private bucket required');
const originals=JSON.parse(nativeBytes.toString()),numeric=new Set(['byte_size','gross_amount','amount','payout','quantity','package_quantity','package_cost','shipping_cost']);
function equal(key:string,a:any,b:any):boolean {
  if(a===b)return true;
  if(numeric.has(key)&&a!=null&&b!=null)return addAmounts([String(a)])===addAmounts([String(b)]);
  if((key.endsWith('_at')||key==='order_ts')&&typeof a==='string'&&typeof b==='string')return Date.parse(a)===Date.parse(b);
  if(a && b && typeof a==='object' && typeof b==='object')return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  return false;
}
function canonical(value:any):any{return Array.isArray(value)?value.map(canonical):value && typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;}
const preserved:any[]=[];
for(const [table,rows] of Object.entries(originals) as Array<[string,any[]]>) {
  if(!/^[a-z_]+$/.test(table)||!rows.length)throw Error('Accepted native table required');
  const columns=[...new Set(rows.flatMap(row=>Object.keys(row)))];
  if(columns.some(key=>!/^[a-z_]+$/.test(key)))throw Error('Fixed accepted fields required');
  const where=table==='tracekit_accounts'?`id=eq.${account}`:table==='tracekit_organizations'?`id=eq.${org}`:`organization_id=eq.${org}`;
  const actual=await all(`${table}?${where}&select=${columns.join(',')}`);
  for(const original of rows) {
    // Accepted provisioning completed this one-way QA transition. Match that
    // exact postimage, as prepare-production-sql.successor.py does; never change
    // the original fixture file or accept arbitrary disabled/revoked drift.
    const expected=table==='commerce_provider_connections'&&original.id==='0f2605b0-c917-5c6f-ae4e-a875b44b730d'?{...original,status:'revoked'}:original;
    if(actual.filter(row=>Object.entries(expected).every(([key,value])=>equal(key,value,row[key]))).length!==1)throw Error('Original fixture drift '+table);
  }
  if(actual.length!==rows.length+(table==='commerce_evidence_records'?3:0))throw Error('Unexpected fixture inventory '+table);
  preserved.push({table,originalRows:rows.length});
}
const metadata=await all(`commerce_evidence_records?organization_id=eq.${org}&select=*`);
if(metadata.length!==111)throw Error('All 111 retained metadata rows required');
const bytes=new Map<string,Uint8Array>();
for(let offset=0;offset<metadata.length;offset+=6)await Promise.all(metadata.slice(offset,offset+6).map(async row=>{
  if(!row.storage_reference.startsWith('commerce-evidence/'+org+'/'))throw Error('Foreign Storage reference');
  const response=await get('/storage/v1/object/'+row.storage_reference);if(!response.ok)throw Error('Retained bytes unavailable');
  const object=new Uint8Array(await response.arrayBuffer());if(object.length!==Number(row.byte_size)||successorDigest(object)!==row.payload_hash)throw Error('Retained byte drift');bytes.set(row.storage_reference,object);
}));
const accepted=JSON.parse(readFileSync(join(predecessorRoot,'production-supplement-manifest.json'),'utf8'));
const predecessors=metadata.filter(row=>row.source_object_type==='financial_reconciliation_v1'&&row.deleted_at===null);
if(predecessors.length!==3||predecessors.some(row=>!accepted.records.some((entry:any)=>entry.row.id===row.id&&entry.sha256===row.payload_hash)))throw Error('Exact production predecessors required');
const prepared=await prepareFinancialSuccessor({organizationId:org,accountId:account,output,predecessors,bytes,validityMs:86400000,longLived:false,all});
const successorManifestSha256=successorDigest(readFileSync(join(output,'successor-manifest.json')));
// Explicit compatibility envelope for the unchanged, pinned Storage-only
// uploader. It commits to these successor artifacts, never initial-install SQL.
const uploadManifest={schema:accepted.schema,runUuid:accepted.runUuid,organizationId:org,accountId:account,
  localOnly:false,projectRef:'uoeosoiegatlqtzemsfv',productionMutations:0,preparedReadOnly:true,executionAuthorized:false,
  authoredAt:prepared.authoredAt,expiresAt:prepared.expiresAt,sealedNativeRowsSha256:accepted.sealedNativeRowsSha256,
  sealedStorageManifestSha256:accepted.sealedStorageManifestSha256,records:prepared.records,successorManifestSha256,
  successorSqlSha256:successorDigest(readFileSync(join(output,'successor.sql'))),requiresAtomicSupersession:true,
  predecessorManifestSha256:'f39965553249942e0bcb9062da19c4aedfa3dc4192b6f88acf6644c00a323ef9'};
writeFileSync(join(output,'production-supplement-manifest.json'),JSON.stringify(uploadManifest,null,2)+'\n',{flag:'wx'});
for(const record of prepared.records) {
  const response=await get('/storage/v1/object/commerce-evidence/'+record.path);
  if(response.status===404)continue;
  if(response.status===400){const body=await response.json();if(body.error==='not_found'&&String(body.statusCode)==='404')continue;}
  throw Error('Object collision or unclassified absence response');
}
writeFileSync(join(output,'READ-ONLY-PREPARATION-RECEIPT.json'),JSON.stringify({status:'PREPARED_NOT_AUTHORIZED',independentWS024:false,productionMutations:0,project:'uoeosoiegatlqtzemsfv',preserved,originalRows:544,actualRetainedBytesVerified:111,
  acceptedProvisioningPostimage:{connectionId:'0f2605b0-c917-5c6f-ae4e-a875b44b730d',status:'revoked',basis:'Existing accepted prepare-production-sql.successor.py exact QA transition'},
  authoredAt:prepared.authoredAt,expiresAt:prepared.expiresAt,executionPreparationExpiresAt:new Date(Date.parse(prepared.authoredAt)+15*60000).toISOString(),
  manifestSha256:successorManifestSha256,uploadManifestSha256:successorDigest(readFileSync(join(output,'production-supplement-manifest.json'))),sqlSha256:successorDigest(readFileSync(join(output,'successor.sql'))),requests},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:'PREPARED_NOT_AUTHORIZED',output,objects:3,productionMutations:0}));
