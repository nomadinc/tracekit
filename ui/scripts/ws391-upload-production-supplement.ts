/** Future, separately authorized Storage-only phase. Never runs from preparation. */
import { readFileSync,writeFileSync,appendFileSync,existsSync,mkdirSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { supabaseAuthHeaders } from '../lib/commerce/supabase-auth';
import { assertProductionPreparationTarget,productionProject } from './ws391-prepare-production-supplement';
const digest=(value:Uint8Array|string)=>createHash('sha256').update(value).digest('hex');
export function requireSupplementUploadAuthorization(auth:any,verification:any,manifestSha256:string,verifierSha256:string,executorSha256:string,now=Date.now()) {
 const fresh=(value:string)=>Number.isFinite(Date.parse(value))&&Date.parse(value)<=now&&now-Date.parse(value)<15*60000;
 if(auth.authorized!==true || auth.phase!=='supplemental_synthetic_financial_evidence_storage_only' ||
  auth.runUuid!=='7723eef7-2d79-45fc-9fa6-0fbae45c7b45'||auth.projectRef!==productionProject ||
  auth.manifestSha256!==manifestSha256 || auth.independentReceiptSha256!==verifierSha256 || auth.executorSha256!==executorSha256 || !fresh(auth.authorizedAt))throw Error('Exact fresh release-owner Storage authorization required');
 if(verification.verifier!=='WS-024'||verification.disposition!=='PASS'||verification.simulated!==false||verification.production!==true||
  verification.projectRef!==productionProject||verification.runUuid!==auth.runUuid||verification.manifestSha256!==manifestSha256||
  verification.fixtureRows!==544||verification.typedSuppliedValues!==7451||verification.absentObjectPaths!==3||verification.privateBucket!==true||
  verification.executionIsolation!==true||!fresh(verification.verifiedAt))throw Error('Fresh independent nonsimulated production preflight required');
}
export async function uploadProductionSupplement(args:{root:string;authorizationPath:string;authorizationSha256:string;verificationPath:string;custody:string;url:string;key:string}) {
 const origin=assertProductionPreparationTarget(args.url,productionProject),manifestPath=join(args.root,'production-supplement-manifest.json');
 const authorizationBytes=readFileSync(args.authorizationPath),verificationBytes=readFileSync(args.verificationPath),manifestBytes=readFileSync(manifestPath);
 if(digest(authorizationBytes)!==args.authorizationSha256 || !args.key)throw Error('Authorization custody or existing credential unavailable');
 const auth=JSON.parse(authorizationBytes.toString()),verification=JSON.parse(verificationBytes.toString()),manifest=JSON.parse(manifestBytes.toString());
 const executorSha256=digest(readFileSync(fileURLToPath(import.meta.url)));
 const guard=()=>requireSupplementUploadAuthorization(auth,verification,digest(manifestBytes),digest(verificationBytes),executorSha256);
 guard();
 if(manifest.localOnly!==false||manifest.projectRef!==productionProject||manifest.productionMutations!==0||manifest.records.length!==3||manifest.runUuid!==auth.runUuid||
  manifest.organizationId!=='7814a3f6-2e02-53cc-b685-202f79804c21'||manifest.accountId!=='d753499e-2827-51db-8dbc-205749b40429'||
  !Number.isFinite(Date.parse(manifest.authoredAt))||Date.parse(manifest.authoredAt)>Date.now()||Date.now()-Date.parse(manifest.authoredAt)>=15*60000)throw Error('Exact fresh production preparation manifest required');
 const headers=supabaseAuthHeaders(args.key),records=manifest.records;
 const scopes=new Map([
  ['efd79375-87b4-5a0e-905a-ec2eecaededa','64515d11-b68d-502a-8576-0b1786c74668'],
  ['73a4b9a2-dd35-595b-bf52-8704da1a839a','5beaad0b-eb10-521c-906b-fd14c705c6a9'],
  ['0f2605b0-c917-5c6f-ae4e-a875b44b730d','1da5a88b-39ae-56f1-8ef4-d3293a38935f'],
 ]);
 const request=(path:string,init:RequestInit={})=>fetch(origin+path,{...init,headers:{...headers,...init.headers},signal:AbortSignal.timeout(30000)});
 const absent=async(path:string)=>{
  const response=await request('/storage/v1/object/commerce-evidence/'+path);
  if(response.status===404)return;
  if(response.status===400) {
   const body=await response.json().catch(()=>null);
   if(body?.error==='not_found'&&String(body.statusCode)==='404')return;
  }
  throw Error('Object collision or unclassified Storage response '+response.status);
 };
 const bucket=await request('/storage/v1/bucket/commerce-evidence');if(!bucket.ok||(await bucket.json()).public!==false)throw Error('Private bucket required');
 const paths=new Set<string>(),ids=new Set<string>();
 for(const record of records) {
  const expected=`${manifest.organizationId}/${record.row.connection_id}/${record.row.provider_account_id}/financial_reconciliation_v1/${record.sha256}`;
  if(scopes.get(record.row.connection_id)!==record.row.provider_account_id || !/^[a-f0-9]{64}$/.test(record.sha256)||record.path!==expected || record.row.organization_id!==manifest.organizationId || record.row.source_object_type!=='financial_reconciliation_v1' ||
   record.row.payload_hash!==record.sha256||record.row.byte_size!==record.byteCount||record.row.storage_reference!=='commerce-evidence/'+expected||
   paths.has(expected)||ids.has(record.row.id))throw Error('Scoped immutable object commitment mismatch');
  paths.add(expected);ids.add(record.row.id);
  const bytes=readFileSync(join(args.root,'objects',record.sha256));if(digest(bytes)!==record.sha256||bytes.length!==record.byteCount)throw Error('Prepared object byte drift');
  const body=JSON.parse(bytes.toString());if(body.provenance?.kind!=='newly_authored_synthetic'||body.provenance?.historicalProviderRun!==false)throw Error('Explicit synthetic provenance required');
  await absent(record.path);
 }
 mkdirSync(args.custody,{recursive:true});const marker=join(args.custody,'SUPPLEMENT-STORAGE-INTENT.json');
 if(existsSync(marker)||existsSync(join(args.custody,'STOP_RECONCILIATION_REQUIRED')))throw Error('Prior phase intent exists; reconcile without retry');
 writeFileSync(marker,JSON.stringify({runUuid:auth.runUuid,phase:auth.phase,projectRef:productionProject,manifestSha256:digest(manifestBytes),authorizationSha256:args.authorizationSha256,
  independentReceiptSha256:digest(verificationBytes),executorSha256,at:new Date().toISOString()},null,2)+'\n',{flag:'wx'});
 const journal=(event:object)=>appendFileSync(join(args.custody,'journal.jsonl'),JSON.stringify({at:new Date().toISOString(),...event})+'\n');
 try {
  for(const record of records) {
   guard();await absent(record.path);journal({phase:'upload-intent',id:record.row.id,path:record.path,sha256:record.sha256});
   const upload=await request('/storage/v1/object/commerce-evidence/'+record.path,{method:'POST',headers:{'Content-Type':'application/json','x-upsert':'false'},body:readFileSync(join(args.root,'objects',record.sha256))});
   if(!upload.ok)throw Error('Immutable upload did not succeed '+upload.status);
   const read=await request('/storage/v1/object/commerce-evidence/'+record.path),bytes=new Uint8Array(await read.arrayBuffer());
   if(!read.ok||bytes.length!==record.byteCount||digest(bytes)!==record.sha256)throw Error('Retained byte verification failed');
   journal({phase:'retained-byte-pass',id:record.row.id,path:record.path,byteCount:bytes.length,sha256:record.sha256});
  }
  writeFileSync(join(args.custody,'UPLOADED-REQUIRES-WS024.json'),JSON.stringify({objects:3,ownByteVerification:'PASS',independentVerification:'PENDING',databaseMetadataApplied:false},null,2)+'\n',{flag:'wx'});
 } catch(error) {
  writeFileSync(join(args.custody,'STOP_RECONCILIATION_REQUIRED'),JSON.stringify({reason:error instanceof Error?error.message:'Uncertain execution',at:new Date().toISOString()})+'\n',{flag:'wx'});
  throw error;
 }
 return {objects:3,databaseMetadataApplied:false,disposition:'HOLD_FOR_WS024_AND_SEPARATE_SQL_PHASE'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 if(process.argv[2]!=='--execute-separately-authorized-storage-only')throw Error('No production execution authorized by this package');
 const [root,authorizationPath,authorizationSha256,verificationPath,custody]=process.argv.slice(3);
 console.log(JSON.stringify(await uploadProductionSupplement({root,authorizationPath,authorizationSha256,verificationPath,custody,
  url:process.env.NEXT_PUBLIC_SUPABASE_URL??'',key:process.env.SUPABASE_SERVICE_ROLE_KEY??''})));
}
