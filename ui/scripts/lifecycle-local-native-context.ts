/** Validation only: exact existing local stack, GET-only, no production credentials. */
import { execFileSync } from 'node:child_process';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { addAmounts } from '../../shared/product-cost-profitability';
import { readSyntheticConfiguration,syntheticConfigurationSeal,financialCommitment,financialInventoryDigest,
  reconciliationInventory,financialInventoryPath,stableFinancialJSON,sealedSyntheticPolicy,maximumSyntheticValidityMs,type SyntheticFinancialAuthority } from '../lib/mission-control/retained-financial-reconciliation';
import { prepareFinancialSuccessor,successorDigest } from './prepare-financial-successor';

export async function localNativeContext(output:string) {
  if(!output.startsWith('/private/tmp/commerce-profit-lifecycle-amend/validation/'))throw Error('Isolated local output required');
  mkdirSync(output,{recursive:true});
  const container=JSON.parse(execFileSync('docker',['inspect','supabase_storage_tracekit-ws024-pr569-validation'],{encoding:'utf8'}))[0];
  if(container.Name!=='/supabase_storage_tracekit-ws024-pr569-validation'||!container.State.Running)throw Error('Exact local runtime required');
  const env=Object.fromEntries(container.Config.Env.map((entry:string)=>entry.split(/=(.*)/s).slice(0,2)));
  const key=env.SERVICE_KEY??env.SUPABASE_SERVICE_KEY;if(!key)throw Error('Existing local read credential required');
  const origin='http://127.0.0.1:56721',headers={apikey:key,Authorization:'Bearer '+key},requests:any[]=[];
  async function get(path:string) {
    if(!path.startsWith('/rest/v1/')&&!path.startsWith('/storage/v1/'))throw Error('Local read path required');
    const start=performance.now(),r=await fetch(origin+path,{method:'GET',headers:{...headers,Prefer:'count=exact'},signal:AbortSignal.timeout(30000)});
    requests.push({path,status:r.status,durationMs:performance.now()-start,at:new Date().toISOString()});return r;
  }
  const all=async(path:string)=>{
    const r=await get('/rest/v1/'+path+'&limit=1000');if(!r.ok)throw Error('Local read failed '+r.status);
    const rows=await r.json(),count=Number(r.headers.get('content-range')?.split('/')[1]);
    if(!Array.isArray(rows)||rows.length>=1000||!Number.isSafeInteger(count)||rows.length!==count)throw Error('Incomplete local read');return rows;
  };
  const originalBytes=readFileSync('/private/tmp/ws021-production-run-7723eef7-2d79-45fc-9fa6-0fbae45c7b45/accepted/native-rows.json');
  const originalManifest=readFileSync('/private/tmp/ws021-production-run-7723eef7-2d79-45fc-9fa6-0fbae45c7b45/storage-manifest.json');
  const originalProvisioningReceipt=readFileSync('/private/tmp/ws021-production-run-7723eef7-2d79-45fc-9fa6-0fbae45c7b45/accepted/install-receipt.json');
  if(successorDigest(originalBytes)!=='4ee55493d723ca497477209cc60f7f9acf69068c395b7d16f4f5f973dd926e62'||successorDigest(originalManifest)!=='03c72832cb09cc938f01c815eebf75ff385da6ce34e37b5943d4585dfc11c6cf')throw Error('Original independent fixture custody required');
  const org='7814a3f6-2e02-53cc-b685-202f79804c21',account='d753499e-2827-51db-8dbc-205749b40429';
  const originals=JSON.parse(originalBytes.toString()),numeric=new Set(['byte_size','gross_amount','amount','payout','quantity','package_quantity','package_cost','shipping_cost']);
  const equal=(key:string,a:any,b:any)=>a===b||numeric.has(key)&&a!=null&&b!=null&&addAmounts([String(a)])===addAmounts([String(b)])||
    (key.endsWith('_at')||key==='order_ts')&&typeof a==='string'&&typeof b==='string'&&Date.parse(a)===Date.parse(b)||
    a&&b&&typeof a==='object'&&typeof b==='object'&&stableFinancialJSON(a)===stableFinancialJSON(b);
  const preservation=[];
  for(const [table,rows] of Object.entries(originals) as Array<[string,any[]]>) {
    const keys=[...new Set(rows.flatMap(row=>Object.keys(row)))];if(!/^[a-z_]+$/.test(table)||keys.some(key=>!/^[a-z_]+$/.test(key)))throw Error('Fixed accepted projection required');
    const where=table==='tracekit_accounts'?`id=eq.${account}`:table==='tracekit_organizations'?`id=eq.${org}`:`organization_id=eq.${org}`;
    const actual=await all(`${table}?${where}&select=${keys.join(',')}`);
    if(actual.length!==rows.length+(table==='commerce_evidence_records'?3:0)||rows.some(expected=>actual.filter(row=>Object.entries(expected).every(([key,value])=>equal(key,value,row[key]))).length!==1))throw Error('Original local fixture drift '+table);
    preservation.push({table,expected:rows.length,actual:actual.length});
  }
  const bucket=await get('/storage/v1/bucket/commerce-evidence');if(!bucket.ok||(await bucket.json()).public!==false)throw Error('Private local bucket required');
  const metadata=await all(`commerce_evidence_records?organization_id=eq.${org}&select=*`);if(metadata.length!==111)throw Error('Original 111 local objects required');
  const bytes=new Map<string,Uint8Array>(),byteReceipt:any[]=[];
  for(let offset=0;offset<metadata.length;offset+=6)await Promise.all(metadata.slice(offset,offset+6).map(async row=>{
    const r=await get('/storage/v1/object/'+row.storage_reference);if(!r.ok)throw Error('Retained local object unavailable');const value=new Uint8Array(await r.arrayBuffer());
    if(value.length!==Number(row.byte_size)||successorDigest(value)!==row.payload_hash)throw Error('Retained local byte drift');bytes.set(row.storage_reference,value);byteReceipt.push({path:row.storage_reference,sha256:row.payload_hash,bytes:value.length});
  }));
  const predecessors=metadata.filter(row=>row.source_object_type==='financial_reconciliation_v1'&&row.deleted_at===null);if(predecessors.length!==3)throw Error('Three exact local predecessors required');
  const configuration=await readSyntheticConfiguration(org,all),configurationSeal=syntheticConfigurationSeal(configuration),inventories=new Map<string,any>();
  for(const row of predecessors) {
    const body=JSON.parse(new TextDecoder().decode(bytes.get(row.storage_reference)!)),inventory:Record<string,any>={};
    for(const table of Object.keys(reconciliationInventory) as Array<keyof typeof reconciliationInventory>) {const actual=await all(financialInventoryPath(table,body.scope));inventory[table]={count:actual.length,sha256:financialInventoryDigest(actual)};}
    if(stableFinancialJSON(inventory)!==stableFinancialJSON(body.inventory)||body.provenance.sealedNativeRowsSha256!==successorDigest(originalBytes)||body.provenance.sealedStorageManifestSha256!==successorDigest(originalManifest))throw Error('Independent native inventory/provisioning mismatch');
    inventories.set(row.id,inventory);
  }
  const verification={scope:'LOCAL_VALIDATION_ONLY',localOrigin:origin,originalRows:544,typedSuppliedValues:7451,preservation,retainedBytes:byteReceipt,verifiedAt:new Date().toISOString()};
  const verificationBytes=JSON.stringify(verification,null,2)+'\n';writeFileSync(join(output,'LIVE-LOCAL-PRESERVATION.json'),verificationBytes,{flag:'wx'});
  const authorityScope='Local test authority only: owner approved bounded release-configuration mechanism and requested native validation. This grants no production policy, release, evidence or installation authority.';
  writeFileSync(join(output,'LOCAL-AUTHORITY-SCOPE.txt'),authorityScope+'\n',{flag:'wx'});
  const authorizedAt=new Date().toISOString(),notAfter=new Date(Date.now()+31*86400000).toISOString();
  const authority:SyntheticFinancialAuthority[]=predecessors.map(row=>{
    const body=JSON.parse(new TextDecoder().decode(bytes.get(row.storage_reference)!));
    return {schema:'synthetic_financial_authority_v1',authorityId:'local-native-'+row.id,datasetId:'accepted-native-synthetic-validation',datasetKind:'synthetic',state:'approved',scope:body.scope,
      policyId:sealedSyntheticPolicy,authorizedAt,notBefore:authorizedAt,notAfter,sourceInventorySha256:financialCommitment(inventories.get(row.id)),configurationSha256:financialCommitment(configurationSeal),
      provisioning:{runUuid:'7723eef7-2d79-45fc-9fa6-0fbae45c7b45',receiptSha256:successorDigest(originalProvisioningReceipt),nativeRowsSha256:successorDigest(originalBytes),storageManifestSha256:successorDigest(originalManifest)},
      reviewReceiptSha256:successorDigest(authorityScope),verificationReceiptSha256:successorDigest(verificationBytes),ownerAuthorizationSha256:successorDigest(authorityScope)};
  });
  writeFileSync(join(output,'local-authority.json'),JSON.stringify(authority,null,2)+'\n',{flag:'wx'});
  const prepared=await prepareFinancialSuccessor({organizationId:org,accountId:account,output:join(output,'candidate-v2'),predecessors,bytes,validityMs:maximumSyntheticValidityMs,longLived:true,syntheticAuthority:authority,all});
  writeFileSync(join(output,'LIVE-LOCAL-REQUESTS.json'),JSON.stringify(requests,null,2)+'\n',{flag:'wx'});
  return {org,account,origin,key,headers,all,authority,prepared,output};
}
