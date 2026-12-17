import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyStemHistoricalProof } from '../lib/commerce/stem-historical-proof';
import { stemLabsSalesPolicy as scope } from '../lib/commerce/stem-labs-sales-policy';
const sha=(v:Uint8Array|string)=>createHash('sha256').update(v).digest('hex');
function fixture(extra:any={}){
 const bytes=Buffer.from(JSON.stringify({provider:'next29',resource:'order',sourceObjectId:'106655',observedAt:'2026-12-10T15:00:00Z',payload:{number:'106655',date_placed:'2026-12-10T14:29:48.649Z',status:'completed',user:{id:'synthetic-provider-person'},...extra}}));
 const candidate:any={id:1560775,provider_order_id:'106655',workspace_id:scope.organizationId,business_context_id:null,stored_person_id:null,evidence_id:'synthetic-proof',byte_size:bytes.length,payload_hash:sha(bytes),mapping_hash:sha(bytes),storage_reference:`commerce-evidence/${scope.organizationId}/${scope.connectionId}/${scope.providerAccountId}/next29_order/${sha(bytes)}`,exact_source_lineage:true,is_test:false,status:'open',status_norm:'completed',source_run_status:'completed',order_ts:'2026-12-10T14:29:48.649Z',provider_customer_id_sha256:sha('synthetic-provider-person'),customer_associations:[{person_id:'synthetic-person',person_status:'active',identity_status:'observed',person_organization:scope.organizationId,person_workspace:scope.organizationId,foreign_source_memberships:0,identity_evidence_id:'synthetic-proof'}]};
 return {candidate,bytes};
}
test('offline source proof binds actual bytes to exact order/customer without granting publication',()=>{
 const f=fixture(),proof=verifyStemHistoricalProof(f.candidate,f.bytes);assert.equal(proof.order_and_identity_bytes_verified,true);assert.equal(proof.activation_ready,false);
});
for(const kind of ['hash','size','customer','foreign','failed-run','ambiguous','changed-evidence'])test(`offline source proof rejects ${kind}`,()=>{
 const f=fixture();
 if(kind==='hash')f.candidate.payload_hash='a'.repeat(64);
 if(kind==='size')f.candidate.byte_size++;
 if(kind==='customer')f.candidate.provider_customer_id_sha256='a'.repeat(64);
 if(kind==='foreign')f.candidate.customer_associations[0].foreign_source_memberships=1;
 if(kind==='failed-run')f.candidate.source_run_status='failed';
 if(kind==='ambiguous')f.candidate.customer_associations.push({...f.candidate.customer_associations[0]});
 if(kind==='changed-evidence')f.candidate.customer_associations[0].identity_evidence_id='other';
 assert.throws(()=>verifyStemHistoricalProof(f.candidate,f.bytes),/contradictory/);
});
for(const raw of [{test:true},{is_test:'true'},{status:'canceled'},{user:{id:'other'}}])test('offline source proof rejects contradictory retained payload',()=>{const f=fixture(raw);assert.throws(()=>verifyStemHistoricalProof(f.candidate,f.bytes),/contradictory/);});
