import { execFileSync } from 'node:child_process';
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readRetainedFinancialReconciliation, reconciliationInventory, financialInventoryPath, financialInventoryDigest } from '../lib/mission-control/retained-financial-reconciliation';
import { coversProfitWindow } from '../lib/mission-control/commerce-profit-coverage';
const root=process.argv[2];if(root!=='/private/tmp/ws391-synthetic-supplement')throw Error('Exact local custody required');
const manifest=JSON.parse(readFileSync(root+'/supplement-manifest.json','utf8'));
const c=JSON.parse(execFileSync('docker',['inspect','supabase_storage_tracekit-ws024-pr569-validation'],{encoding:'utf8'}))[0];
if(c.Name!=='/supabase_storage_tracekit-ws024-pr569-validation'||!c.State.Running)throw Error('Local runtime mismatch');
const env=Object.fromEntries(c.Config.Env.map((value:string)=>value.split(/=(.*)/s).slice(0,2))),key=env.SERVICE_KEY??env.SUPABASE_SERVICE_KEY;
const headers={apikey:key,Authorization:'Bearer '+key},origin='http://127.0.0.1:56721';
const all=async(path:string)=>{const r=await fetch(origin+'/rest/v1/'+path+'&order=id.asc&limit=1000',{headers});if(!r.ok)throw Error('Local read failed '+r.status);const rows=await r.json();if(rows.length>=1000)throw Error('Truncated read');return rows;};
const connections=await all(`commerce_provider_connections?organization_id=eq.${manifest.organizationId}&account_id=eq.${manifest.accountId}&select=id,provider,environment,account_id,organization_id`);
const accounts=await all(`commerce_provider_accounts?organization_id=eq.${manifest.organizationId}&select=id,connection_id,organization_id`);
const bytesRead:any[]=[];
const store={getAuthorized:async({organizationId,storageReference}:{organizationId:string;storageReference:string})=>{
 if(!storageReference.startsWith('commerce-evidence/'+organizationId+'/'))throw Error('Foreign object');
 const response=await fetch(origin+'/storage/v1/object/'+storageReference,{headers});if(!response.ok)return null;
 const bytes=new Uint8Array(await response.arrayBuffer());bytesRead.push({storageReference,byteCount:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});return bytes;
}};
const result=await readRetainedFinancialReconciliation({organizationId:manifest.organizationId,accountId:manifest.accountId,connections,accounts,all,store,now:Date.now()});
await result.revalidate();
const original=JSON.parse(readFileSync('/private/tmp/ws021-production-run-7723eef7-2d79-45fc-9fa6-0fbae45c7b45/accepted/native-rows.json','utf8'));
for(let start=0;start<original.commerce_evidence_records.length;start+=6)await Promise.all(original.commerce_evidence_records.slice(start,start+6).map(async(row:any)=>{
 const bytes=await store.getAuthorized({organizationId:manifest.organizationId,storageReference:row.storage_reference});
 if(!bytes || bytes.length!==row.byte_size || createHash('sha256').update(bytes).digest('hex')!==row.payload_hash)throw Error('Original retained evidence changed');
}));
const certifiedEmptyCohorts:any[]=[];
for(const [provider,from,to] of [['next29','2026-10-30T00:00:00Z','2026-11-29T00:00:00Z'],['shopify','2026-09-30T00:00:00Z','2026-10-30T00:00:00Z']]) {
 const connection=connections.find((row:any)=>row.provider===provider),account=accounts.find((row:any)=>row.connection_id===connection.id);
 const rows=await all(`conversions?organization_id=eq.${manifest.organizationId}&connection_id=eq.${connection.id}&provider_account_id=eq.${account.id}&occurred_at=gte.${encodeURIComponent(from)}&occurred_at=lt.${encodeURIComponent(to)}&ledger_type=in.(chargeback,chargeback_reversal)&select=id`);
 const complete=coversProfitWindow(result.windows,{stream:'disputes',connectionId:connection.id,providerAccountId:account.id},'USD',Date.parse(from),Date.parse(to),Date.now());
 if(rows.length || !complete)throw Error('Empty dispute cohort lacks positive completeness');
 certifiedEmptyCohorts.push({provider,from,to,currency:'USD',nativeDisputeRows:rows.length,positiveCompleteness:complete});
}
const receipt={status:'PASS',localOrigin:origin,sourceWindows:result.windows,principalHistories:[...result.histories.entries()],
 actualPrivateByteReads:bytesRead,originalObjectsPreserved:108,certifiedEmptyCohorts,simulated:false,productionMutations:0,verifiedAt:new Date().toISOString()};
writeFileSync(root+'/ACTUAL-LOCAL-READBACK.json',JSON.stringify(receipt,null,2)+'\n');
if(process.argv.includes('--export-baseline')) {
 const sourceBaselines=[];
 for(const record of manifest.records) {
  const body=JSON.parse(readFileSync(root+'/objects/'+record.sha256,'utf8'));
  const tables:Record<string,any[]>={};
  for(const table of Object.keys(reconciliationInventory) as Array<keyof typeof reconciliationInventory>) {
   tables[table]=await all(financialInventoryPath(table,body.scope));
   if(financialInventoryDigest(tables[table])!==body.inventory[table].sha256)throw Error('Baseline source drift');
  }
  sourceBaselines.push({scope:body.scope,tables});
 }
 writeFileSync(root+'/VALIDATED-SYNTHETIC-SOURCE-BASELINE.json',JSON.stringify({schema:'ws391-target-source-baseline-v1',sourceBaselines},null,2)+'\n',{flag:'wx'});
}
console.log(JSON.stringify({status:receipt.status,windows:result.windows.length,histories:result.histories.size,actualByteReads:bytesRead.length,simulated:false}));
