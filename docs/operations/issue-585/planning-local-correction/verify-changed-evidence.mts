/** Read-only refresh for the SAME independently verified 158 IDs. No publication.
 * Only changed order objects are retrieved; unchanged identity byte proofs are
 * reused only when their complete identity/evidence/membership guards agree.
 */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {sha,metadataExclusion} from '../../../../scripts/lib/stem-historical-batch.mts';
import {normalizeNext29Order} from '../../../../api/src/connectors/next29/normalize.ts';
const root=process.cwd(),out=process.argv[2];
if(!out)throw Error('New private output directory required');
const originalBytes=await readFile(resolve(root,'docs/operations/issue-585/evidence/historical-current/current-cohort.json'));
if(sha(originalBytes)!=='a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc')throw Error('Accepted proof drift');
const original=JSON.parse(originalBytes.toString()),sql=await readFile(resolve(root,'docs/operations/issue-585/historical-batch-metadata.sql'),'utf8');
const stable=(v:any):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
function current(){return JSON.parse(execFileSync('/private/etc/tracekit-owner-release/bin/psql',['-XqAt','--no-password','-v','ON_ERROR_STOP=1','service=issue585-admin','-c',sql],{encoding:'utf8',maxBuffer:5_000_000,timeout:20000,env:{...process.env,PGSERVICEFILE:'/private/tmp/tk585/pg_service.conf',PGPASSFILE:'/private/tmp/tk585/pgpass',PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=10000'}}));}
const before=current(),map=new Map(before.rows.map((r:any)=>[r.id,r]));
if(before.rows.length!==245||map.size!==245||original.guards.length!==158)throw Error('Allowlist drift');
const key=process.env.SUPABASE_STORAGE_API_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
const bearer=process.env.SUPABASE_STORAGE_BEARER||process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!key||!bearer)throw Error('Existing authorized Storage environment required; no credential lookup or creation');
await mkdir(out,{mode:0o700});
const cache=new Map<string,Uint8Array>(),verified:any[]=[],excluded:any[]=[];let gets=0,reused=0;
for(const old of original.guards){
 const fresh:any=map.get(old.id),proof=original.verified.find((v:any)=>v.order_id===old.id);
 try{
  if(!fresh||!proof||!proof.byte_verified||proof.publication_authorized!==false||proof.metadata_guard_sha256!==sha(JSON.stringify(old)))throw Error('prior_proof_binding');
  const reason=metadataExclusion(fresh);if(reason)throw Error(reason);
  for(const k of ['provider_order_id','canonical_order_id','workspace_id','stored_person_id','provider_customer_id_sha256','order_ts'])if(stable(fresh[k])!==stable(old[k]))throw Error('ownership_or_provider_identity_changed');
  const a={...old.customer_associations[0]},b={...fresh.customer_associations[0]};delete a.person_preimage_sha256;delete b.person_preimage_sha256;
  if(stable(a)!==stable(b)||proof.person_id!==b.person_id||proof.identity_payload_sha256!==b.identity_evidence.payload_hash||proof.identity_evidence_id!==b.identity_evidence_id)throw Error('identity_proof_changed_requires_separate_verification');
  if(fresh.payload_hash===old.payload_hash){
   if(fresh.byte_size!==old.byte_size||fresh.storage_reference!==old.storage_reference||proof.payload_sha256!==fresh.payload_hash)throw Error('unchanged_byte_proof_binding');reused++;
  }else{
   let bytes=cache.get(fresh.storage_reference);
   if(!bytes){
    gets++;if(gets>42)throw Error('changed_object_allowance_exceeded');
    const url='https://uoeosoiegatlqtzemsfv.supabase.co/storage/v1/object/authenticated/'+fresh.storage_reference.split('/').map(encodeURIComponent).join('/');
    const res=await fetch(url,{method:'GET',headers:{apikey:key,Authorization:'Bearer '+bearer},redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!res.ok||!res.body)throw Error('changed_object_unavailable');
    const chunks:Uint8Array[]=[];let size=0;for await(const chunk of res.body as any){size+=chunk.length;if(size>2_000_000)throw Error('object_size_limit');chunks.push(chunk);}
    bytes=Buffer.concat(chunks);cache.set(fresh.storage_reference,bytes);
   }
   if(bytes.length!==fresh.byte_size||sha(bytes)!==fresh.payload_hash)throw Error('retained_bytes_mismatch');
   const e=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(e.provider!=='next29'||e.resource!=='order'||String(e.sourceObjectId)!==fresh.provider_order_id||!Number.isFinite(Date.parse(e.observedAt))||!e.payload?.user?.id||sha(String(e.payload.user.id))!==fresh.provider_customer_id_sha256)throw Error('provider_identity_mismatch');
   if([e.payload.test,e.payload.is_test].some(v=>v===true||v==='true'))throw Error('retained_test');
   const n=normalizeNext29Order(e.payload);if(n.sourceObjectId!==fresh.provider_order_id||n.statusNorm!=='completed'||Date.parse(n.orderTs)!==Date.parse(fresh.order_ts))throw Error('normalized_order_mismatch');
  }
  verified.push({...proof,evidence_id:fresh.evidence_id,payload_sha256:fresh.payload_hash,metadata_guard_sha256:sha(JSON.stringify(fresh)),order_preimage_sha256:fresh.full_order_preimage_sha256,identity_byte_proof_reused:true});
 }catch(e){const m=e instanceof Error?e.message:'verification_failed';excluded.push({order_id:old.id,reason:/^[a-z_]+$/.test(m)?m:'private_object_unavailable_or_invalid'});}
}
const after=current(),latest=new Map(after.rows.map((r:any)=>[r.id,r]));
const final=verified.filter(v=>{if(stable(map.get(v.order_id))===stable(latest.get(v.order_id)))return true;excluded.push({order_id:v.order_id,reason:'concurrent_metadata_change'});return false;});
const receipt={schema_version:1,verified_at:new Date().toISOString(),original_cohort_sha256:sha(originalBytes),current_metadata_rechecked:true,verified_orders:final.length,verified_people:new Set(final.map(v=>v.person_id)).size,excluded_count:87+excluded.length,verified:final,guards:final.map(v=>latest.get(v.order_id)),excluded:[...original.excluded,...excluded],private_storage_gets:gets,unchanged_order_byte_proofs_reused:reused,unchanged_identity_byte_proofs_reused:final.length,publication_authorized:false,approved_rows:0,pilot_receipt_separate:true};
const text=JSON.stringify(receipt,null,2)+'\n';await writeFile(resolve(out,'receipt.json'),text,{flag:'wx',mode:0o600});await writeFile(resolve(out,'SHA256SUMS'),sha(text)+'  receipt.json\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify({verified_orders:receipt.verified_orders,verified_people:receipt.verified_people,excluded:receipt.excluded_count,storage_gets:gets,current_metadata_rechecked:true,receipt_sha256:sha(text),publication_authorized:false}));
