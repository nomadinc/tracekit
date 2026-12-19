/** Local synthetic authoring only. Never reads the financial oracle. */
import { readFileSync, writeFileSync, mkdirSync, existsSync, openSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { financialInventoryDigest, financialInventoryPath, reconciliationInventory, reconciliationType, stableFinancialJSON, readRetainedFinancialReconciliation } from '../lib/mission-control/retained-financial-reconciliation';
import { verifyPrincipalHistory } from '../lib/mission-control/commerce-profit-coverage';

const root=process.argv[2];
if(!root || !root.startsWith('/private/tmp/ws391-'))throw Error('Explicit isolated authoring output required');
const installing=process.argv.includes('--install-local');
const origin='http://127.0.0.1:56721';
const container='supabase_storage_tracekit-ws024-pr569-validation';
const inspected=JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}))[0];
if(inspected.Name!=='/'+container || !inspected.State.Running)throw Error('Unexpected local stack');
for(const [name,port,inner] of [['supabase_kong_tracekit-ws024-pr569-validation','56721','8000/tcp'],
 ['supabase_db_tracekit-ws024-pr569-validation','56722','5432/tcp']]) {
 const target=JSON.parse(execFileSync('docker',['inspect',name],{encoding:'utf8'}))[0];
 if(target.Name!=='/'+name || !target.State.Running || !target.NetworkSettings.Ports[inner]?.some((binding:any)=>binding.HostPort===port))throw Error('Approved local port binding drift');
}
const env=Object.fromEntries(inspected.Config.Env.map((entry:string)=>entry.split(/=(.*)/s).slice(0,2)));
const key=env.SERVICE_KEY ?? env.SUPABASE_SERVICE_KEY;
if(!key)throw Error('Local authentication unavailable');
const headers={apikey:key,Authorization:'Bearer '+key};
const hash=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
async function request(path:string,init:RequestInit={}) {
 const response=await fetch(origin+path,{...init,headers:{...headers,...init.headers}});
 return response;
}
async function all(path:string) {
 const response=await request('/rest/v1/'+path+'&order=id.asc&limit=20000');
 if(!response.ok)throw Error('Local read failed '+response.status+' '+path.split('?')[0]);
 const rows=await response.json();if(!Array.isArray(rows)||rows.length>=1000)throw Error('Unbounded or truncated local read');return rows;
}
function uuid(name:string) {
 const namespace=Buffer.from('7723eef72d7945fc9fa60fbae45c7b45','hex');
 const bytes=createHash('sha1').update(namespace).update(name).digest().subarray(0,16);
 bytes[6]=(bytes[6]&15)|80;bytes[8]=(bytes[8]&63)|128;
 const hex=bytes.toString('hex');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
const accepted='/private/tmp/ws021-production-run-7723eef7-2d79-45fc-9fa6-0fbae45c7b45';
const nativeBytes=readFileSync(join(accepted,'accepted/native-rows.json'));
const storageBytes=readFileSync(join(accepted,'storage-manifest.json'));
if(hash(nativeBytes)!=='4ee55493d723ca497477209cc60f7f9acf69068c395b7d16f4f5f973dd926e62' ||
 hash(storageBytes)!=='03c72832cb09cc938f01c815eebf75ff385da6ce34e37b5943d4585dfc11c6cf')throw Error('Original fixture custody drift');
const native=JSON.parse(nativeBytes.toString());
const org=native.tracekit_organizations[0].id,account=native.tracekit_accounts[0].id;
const connections=await all(`commerce_provider_connections?organization_id=eq.${org}&account_id=eq.${account}&select=id,provider,environment,status,organization_id,account_id`);
const accounts=await all(`commerce_provider_accounts?organization_id=eq.${org}&select=id,connection_id,organization_id`);
if(connections.length!==3 || accounts.length!==3 || connections.some((row:any)=>row.environment!=='sandbox' ||
 !['disabled','revoked'].includes(row.status) || !native.commerce_provider_connections.some((source:any)=>source.id===row.id)))throw Error('Synthetic source scope drift');
mkdirSync(root,{recursive:true});mkdirSync(join(root,'objects'),{recursive:true});
const marker=join(root,'LOCAL-INSTALL-INTENT.json');
const journal=(event:object)=>appendFileSync(join(root,'journal.jsonl'),JSON.stringify({at:new Date().toISOString(),...event})+'\n');
const manifestPath=join(root,'supplement-manifest.json');
if(!installing && existsSync(manifestPath))throw Error('Preserve existing prepared supplement');
const manifest:any=installing?JSON.parse(readFileSync(manifestPath,'utf8')):{schema:'ws391-synthetic-financial-supplement-v1',
 runUuid:'7723eef7-2d79-45fc-9fa6-0fbae45c7b45',localOnly:true,organizationId:org,accountId:account,
 authoredAt:new Date().toISOString(),sealedNativeRowsSha256:hash(nativeBytes),sealedStorageManifestSha256:hash(storageBytes),records:[]};
if(installing) {
 const commitment=process.argv.find(value=>value.startsWith('--manifest-sha256='))?.slice('--manifest-sha256='.length);
 if(!commitment || commitment!==hash(readFileSync(manifestPath)))throw Error('Exact reviewed supplemental manifest commitment required');
}
const bucket=await request('/storage/v1/bucket/commerce-evidence');
if(!bucket.ok || (await bucket.json()).public!==false)throw Error('Private local evidence bucket required');
const originalEvidence=native.commerce_evidence_records;
for(let start=0;start<originalEvidence.length;start+=6)await Promise.all(originalEvidence.slice(start,start+6).map(async(row:any)=>{
 const response=await request('/storage/v1/object/'+row.storage_reference);
 if(!response.ok)throw Error('Original retained object missing');const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.byteLength!==row.byte_size || hash(bytes)!==row.payload_hash)throw Error('Original retained bytes drift');
}));
if(!installing)for(const connection of connections) {
 const owned=accounts.filter((row:any)=>row.connection_id===connection.id);if(owned.length!==1)throw Error('Ambiguous source account');
 const scope={organizationId:org,accountId:account,connectionId:connection.id,providerAccountId:owned[0].id};
 const snapshot:Record<string,any[]>={},inventory:Record<string,object>={};
 for(const table of Object.keys(reconciliationInventory) as Array<keyof typeof reconciliationInventory>) {
  const rows=await all(financialInventoryPath(table,scope));
  const sealed=native[table].filter((row:any)=>row.connection_id===scope.connectionId && row.provider_account_id===scope.providerAccountId);
  const identity=table==='platform_orders'?'canonical_order_id':'id';
  if(stableFinancialJSON(rows.map((row:any)=>row[identity]).sort())!==stableFinancialJSON(sealed.map((row:any)=>row[identity]).sort()))throw Error('Native inventory ownership drift '+table);
  snapshot[table]=rows;inventory[table]={count:rows.length,sha256:financialInventoryDigest(rows)};
 }
 const operations:any[]=[];
 const adjustments=[...snapshot.commerce_refund_events.map(event=>({event,kind:'refund',operation:event.provider_refund_id})),
  ...snapshot.conversions.filter(event=>['chargeback','chargeback_reversal'].includes(event.ledger_type)).map(event=>({event,
   kind:event.ledger_type==='chargeback'?'dispute':'reversal',operation:event.source_event_id}))];
 for(const canonical of new Set(adjustments.map(item=>item.event.canonical_order_id))) {
  const orders=snapshot.platform_orders.filter(order=>order.canonical_order_id===canonical);
  if(orders.length!==1)throw Error('Ambiguous original economic sale');const order=orders[0];
  const capture='synthetic-capture:'+uuid(stableFinancialJSON([org,connection.id,scope.providerAccountId,canonical,order.currency,'original-capture']));
  const facts={canonical_order_id:canonical,connection_id:connection.id,provider_account_id:scope.providerAccountId,currency:order.currency};
  const history:any[]=[{...facts,kind:'capture',operation:capture,amount:order.gross_amount,occurred_at:order.order_ts,
   design:'newly authored single original payment capture for the owned synthetic economic sale'}];
  for(const item of adjustments.filter(item=>item.event.canonical_order_id===canonical)) {
   if(item.event.currency!==order.currency)throw Error('Cross-currency operation');
   const parent=item.kind==='refund'?item.event.provider_payment_id:item.event.parent_transaction_id;
   if(parent && parent!==capture)throw Error('Native parent cannot be overridden');
   if(item.kind==='reversal')throw Error('Reversal requires explicit original dispute identity design');
   history.push({...facts,kind:item.kind,operation:item.operation,nativeEventId:item.event.id,parent:capture,
    amount:String(item.event.amount).replace(/^-/,''),occurred_at:item.event.occurred_at});
  }
  if(verifyPrincipalHistory(history)===null)throw Error('Invalid synthetic principal allocation');operations.push(...history);
 }
 const bases=connection.provider==='everflow'?{affiliate_obligations:'approved_accrual'}:
  {sales:'gross_before_adjustments',refunds:'recognized_refund_principal',disputes:'signed_dispute_principal',processing_fees:'reconciled_actual'};
 const body={schema:reconciliationType,scope,authoredAt:manifest.authoredAt,
  provenance:{kind:'newly_authored_synthetic',historicalProviderRun:false,authorization:'Prompt391 release-owner synthetic financial evidence amendment',
   sealedNativeRowsSha256:hash(nativeBytes),sealedStorageManifestSha256:hash(storageBytes),
   design:'Complete sealed synthetic source inventory; capture identities authored from scoped canonical sale ownership, never from oracle matching.'},
  inventoryVersion:1,terminalInventory:true,unresolvedWork:0,inventory,operations,
  windows:Object.entries(bases).map(([stream,basis])=>({stream,basis,currency:'USD',complete:true,
   from:'2026-09-30T00:00:00.000Z',to:'2026-11-29T00:00:00.000Z',principalHistoryFrom:'2026-09-30T00:00:00.000Z',
   freshUntil:new Date(Date.parse(manifest.authoredAt)+86400000).toISOString()}))};
 const bytes=Buffer.from(stableFinancialJSON(body));const digest=hash(bytes);
 const path=`${org}/${connection.id}/${scope.providerAccountId}/${reconciliationType}/${digest}`;
 const id=uuid(stableFinancialJSON([scope,reconciliationType,hash(nativeBytes),'amendment-1']));
 const row={id,organization_id:org,connection_id:connection.id,provider_account_id:scope.providerAccountId,
  source_object_type:reconciliationType,source_object_id:id,payload_hash:digest,storage_reference:'commerce-evidence/'+path,
  storage_backend:'object_storage',content_type:'application/json',byte_size:bytes.byteLength,observed_at:manifest.authoredAt,
  deleted_at:null,
  pii_classification:'none',retention_policy:'commerce-provider-raw-v1',metadata:{provenance_kind:'newly_authored_synthetic',historical_provider_run:false}};
 writeFileSync(join(root,'objects',digest),bytes,{flag:'wx'});manifest.records.push({row,path,sha256:digest,byteCount:bytes.byteLength,
  operationIds:operations.map(operation=>operation.operation),nativeAdjustmentIds:adjustments.map(item=>item.event.id)});
}
if(!installing) {
 const preparedRows=manifest.records.map((item:any)=>item.row);
 const priorAll=all;
 const read=await readRetainedFinancialReconciliation({organizationId:org,accountId:account,connections,accounts,now:Date.now(),
  all:async path=>path.includes('source_object_type=eq.'+reconciliationType)?preparedRows:priorAll(path),
  store:{getAuthorized:async({storageReference})=>{const record=manifest.records.find((item:any)=>item.row.storage_reference===storageReference);return record?readFileSync(join(root,'objects',record.sha256)):null;}}});
 await read.revalidate();
 writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 journal({phase:'prepared',objects:manifest.records.length,rows:preparedRows.length,sourceWindows:read.windows.length,principalHistories:read.histories.size,productionMutations:0});
 console.log(JSON.stringify({status:'PREPARED_LOCAL_ONLY',objects:preparedRows.length,windows:read.windows.length,histories:read.histories.size}));
} else {
 if(existsSync(marker))throw Error('Local supplemental installation already attempted; reconcile journal');
 if(manifest.localOnly!==true || manifest.organizationId!==org || manifest.accountId!==account || manifest.records.length!==3)throw Error('Prepared manifest drift');
 const prior=await all(`commerce_evidence_records?organization_id=eq.${org}&source_object_type=eq.${reconciliationType}&select=id`);
 if(prior.length)throw Error('Supplement collision');
 for(const record of manifest.records) {
  const bytes=readFileSync(join(root,'objects',record.sha256));if(hash(bytes)!==record.sha256 || bytes.length!==record.byteCount)throw Error('Prepared byte drift');
  if(record.row.payload_hash!==record.sha256 || record.row.byte_size!==record.byteCount ||
   record.row.storage_reference!=='commerce-evidence/'+record.path || record.row.source_object_type!==reconciliationType)throw Error('Prepared record commitment drift');
  const response=await request('/storage/v1/object/commerce-evidence/'+record.path);
  const missing=response.status===404 || response.status===400 && await response.json().then(body=>body.error==='not_found' && String(body.statusCode)==='404').catch(()=>false);
  if(!missing)throw Error('Storage collision or uncertain preflight');
 }
 const preparedRows=manifest.records.map((record:any)=>record.row);
 const fresh=await readRetainedFinancialReconciliation({organizationId:org,accountId:account,connections,accounts,now:Date.now(),
  all:async path=>path.includes('source_object_type=eq.'+reconciliationType)?preparedRows:all(path),
  store:{getAuthorized:async({storageReference})=>{const record=manifest.records.find((record:any)=>record.row.storage_reference===storageReference);return record?readFileSync(join(root,'objects',record.sha256)):null;}}});
 await fresh.revalidate();
 const fd=openSync(marker,'wx',0o600);writeFileSync(fd,JSON.stringify({manifestSha256:hash(readFileSync(manifestPath)),localOrigin:origin,authorized:'Prompt391 synthetic amendment',at:new Date().toISOString()}));
 journal({phase:'local-install-intent',productionMutations:0});
 for(const record of manifest.records) {
  const response=await request('/storage/v1/object/commerce-evidence/'+record.path,{method:'POST',headers:{'Content-Type':'application/json','x-upsert':'false'},body:readFileSync(join(root,'objects',record.sha256))});
  if(!response.ok)throw Error('Local immutable upload failed '+response.status);
  const read=await request('/storage/v1/object/commerce-evidence/'+record.path);const bytes=new Uint8Array(await read.arrayBuffer());
  if(!read.ok || bytes.length!==record.byteCount || hash(bytes)!==record.sha256)throw Error('Local retained byte verification failed');
  journal({phase:'local-object-verified',id:record.row.id,sha256:record.sha256});
 }
 const values=JSON.stringify(manifest.records.map((item:any)=>item.row));
 const sql=`BEGIN ISOLATION LEVEL SERIALIZABLE; SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='2s'; SELECT pg_advisory_xact_lock(hashtextextended('ws391-synthetic-financial-supplement',0)); INSERT INTO public.commerce_evidence_records SELECT * FROM jsonb_populate_recordset(NULL::public.commerce_evidence_records,$ws391$${values}$ws391$::jsonb); COMMIT;`;
 // Explicit supplied column list below preserves all table defaults.
 const columns=Object.keys(manifest.records[0].row);
 const insert=`INSERT INTO public.commerce_evidence_records (${columns.map(key=>'"'+key+'"').join(',')}) SELECT ${columns.map(key=>'s."'+key+'"').join(',')} FROM jsonb_populate_recordset(NULL::public.commerce_evidence_records,$ws391$${values}$ws391$::jsonb) s;`;
 const exact=sql.replace(/INSERT INTO public\.commerce_evidence_records[\s\S]*; COMMIT;/,insert+' COMMIT;');
 writeFileSync(join(root,'local-install-executed.sql'),exact+'\n',{flag:'wx'});
 const receipt=execFileSync('docker',['exec','-i','supabase_db_tracekit-ws024-pr569-validation','psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:exact,encoding:'utf8'});
 writeFileSync(join(root,'LOCAL-COMMIT.txt'),receipt);if(!/COMMIT/.test(receipt))throw Error('Uncertain local commit');
 journal({phase:'local-commit',rows:3,objects:3,productionMutations:0});
 console.log(JSON.stringify({status:'LOCAL_COMMIT',rows:3,objects:3,productionMutations:0}));
}
