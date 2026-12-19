import { readFile,writeFile,mkdir,realpath } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve,relative,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { metadataExclusion,verifyCohort,sha } from './lib/stem-historical-batch.mts';

// Read-only bounded operations. Never loads .env, creates credentials, installs,
// changes database state, follows HTTP redirects, or retains provider payloads.
const args=process.argv.slice(2), options:Record<string,string>={};
for(let i=0;i<args.length;i+=2){if(!['--output','--metadata','--offline-root'].includes(args[i])||!args[i+1])throw Error('Usage: --output NEW_DIRECTORY [--metadata SNAPSHOT_JSON --offline-root PRIVATE_ROOT]');options[args[i]]=args[i+1];}
if(!options['--output'])throw Error('New output directory required');
const base=fileURLToPath(new URL('../docs/operations/issue-585/',import.meta.url));
const allowlist=JSON.parse(await readFile(resolve(base,'historical-coverage.json'),'utf8')).rows.map((r:any)=>r.id).sort((a:number,b:number)=>a-b);
const sql=await readFile(resolve(base,'historical-batch-metadata.sql'),'utf8');
function current(){return JSON.parse(execFileSync('psql',['-XAt','--no-password','-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8',maxBuffer:5_000_000,timeout:60000,stdio:['ignore','pipe','pipe'],env:{...process.env,PGOPTIONS:(process.env.PGOPTIONS||'')+' -c default_transaction_read_only=on -c statement_timeout=45000'}}));}
function validate(m:any){if(m.schema_version!==1||!Array.isArray(m.rows)||JSON.stringify(m.rows.map((r:any)=>r.id).sort((a:number,b:number)=>a-b))!==JSON.stringify(allowlist))throw Error('Exact 245-row allowlist required');return m;}
let before:any;
try{before=validate(options['--metadata']?JSON.parse(await readFile(options['--metadata'],'utf8')):current());}catch{throw Error('Current read-only metadata unavailable or allowlist differs; no private retrieval performed.');}
const offline=options['--offline-root']?await realpath(options['--offline-root']):null;
const key=process.env.SUPABASE_STORAGE_API_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY, bearer=process.env.SUPABASE_STORAGE_BEARER||process.env.SUPABASE_SERVICE_ROLE_KEY;
const origin='https://uoeosoiegatlqtzemsfv.supabase.co';
if(!offline&&(!bearer||!key))throw Error('Existing authorized Storage bearer and API key required in operator environment; no credential lookup or creation attempted.');
const cache=new Map<string,Uint8Array>();let cacheBytes=0,gets=0;
async function read(e:any){
  if(cache.has(e.storage_reference))return cache.get(e.storage_reference)!;
  if(!Number.isSafeInteger(e.byte_size)||e.byte_size<1||e.byte_size>2_000_000)throw Error('invalid size');
  let bytes:Uint8Array;
  if(offline){const f=await realpath(resolve(offline,e.storage_reference.slice('commerce-evidence/'.length))),rel=relative(offline,f);if(rel==='..'||rel.startsWith('..'+sep)||rel.startsWith(sep))throw Error('invalid path');bytes=await readFile(f);}
  else {
    gets++;
    const url=origin+'/storage/v1/object/authenticated/'+e.storage_reference.split('/').map(encodeURIComponent).join('/');
    const res=await fetch(url,{method:'GET',headers:{apikey:key!,Authorization:'Bearer '+bearer},redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!res.ok||!res.body)throw Error('object unavailable');
    const reader=res.body.getReader(),chunks:Uint8Array[]=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000){await reader.cancel();throw Error('object size');}chunks.push(value);}
    bytes=Buffer.concat(chunks);
  }
  if(cacheBytes+bytes.length<=50_000_000){cache.set(e.storage_reference,bytes);cacheBytes+=bytes.length;}
  return bytes;
}
const result=await verifyCohort(before.rows,read);
let after:any=null;
if(!options['--metadata']){try{after=validate(current());}catch{throw Error('Final current metadata unavailable; no current cohort receipt issued.');}}
if(after){const fresh=new Map(after.rows.map((r:any)=>[r.id,sha(JSON.stringify(r))]));result.verified=result.verified.filter(v=>{if(fresh.get(v.order_id)===v.metadata_guard_sha256)return true;result.excluded.push({order_id:v.order_id,reason:'concurrent_metadata_change'});return false;});}
result.verified_orders=result.verified.length;result.verified_people=new Set(result.verified.map(v=>v.person_id)).size;
const receipt={schema_version:1,verified_at:new Date().toISOString(),metadata_read_at:before.read_at,current_metadata_rechecked:!!after,private_storage_gets:gets,metadata_candidates:before.rows.length,metadata_prequalified:before.rows.filter((r:any)=>!metadataExclusion(r)).length,metadata_sha256:sha(JSON.stringify(before.rows)),...result,transaction_time_cas_required:true,writer_hold:false,proposed_database_writes:0};
await mkdir(options['--output'],{mode:0o700});
const text=JSON.stringify(receipt,null,2)+'\n';await writeFile(resolve(options['--output'],'receipt.json'),text,{flag:'wx',mode:0o600});
await writeFile(resolve(options['--output'],'SHA256SUMS'),sha(text)+'  receipt.json\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify({verified_orders:receipt.verified_orders,verified_people:receipt.verified_people,excluded:receipt.excluded.length,current_metadata_rechecked:receipt.current_metadata_rechecked,receipt_sha256:sha(text),publication_authorized:false}));
