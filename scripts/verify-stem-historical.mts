import { readFile,writeFile,realpath } from 'node:fs/promises';
import { resolve,relative,sep } from 'node:path';
import { verifyStemHistoricalProof } from '../ui/lib/commerce/stem-historical-proof.ts';

// Offline, selected objects only; never loads env, makes network calls or writes DB.
const [metadataPath,privateRoot,output]=process.argv.slice(2);
if(!metadataPath||!privateRoot||!output)throw Error('Usage: node --import ./ui/node_modules/tsx/dist/loader.mjs scripts/verify-stem-historical.mts METADATA PRIVATE_ROOT OUTPUT');
const metadata=JSON.parse(await readFile(metadataPath,'utf8'));
if(metadata.schema_version!==1||!Array.isArray(metadata.rows)||metadata.rows.length!==2||new Set(metadata.rows.map((r:any)=>r.id)).size!==2)throw Error('Expected the exact two-order selected manifest.');
const root=await realpath(privateRoot),verified=[];
for(const candidate of metadata.rows){
  const ref=candidate.storage_reference;
  if(!ref.startsWith('commerce-evidence/'))throw Error('Invalid retained object path');
  const path=await realpath(resolve(root,ref.slice('commerce-evidence/'.length))),rel=relative(root,path);
  if(rel.startsWith('..'+sep)||rel==='..'||rel.startsWith(sep))throw Error('Invalid retained object path');
  verified.push(verifyStemHistoricalProof(candidate,await readFile(path)));
}
if(new Set(verified.map(v=>v.person_id)).size!==2)throw Error('Selected cohort must establish two distinct people.');
await writeFile(output,JSON.stringify({verified_at:new Date().toISOString(),verified_orders:verified.length,verified_people:2,approved_rows:0,activation_ready:false,verified},null,2)+'\n',{flag:'wx',mode:0o600});
console.log('Verified 2 retained orders and 2 exact customer associations. Activation remains unauthorized.');
