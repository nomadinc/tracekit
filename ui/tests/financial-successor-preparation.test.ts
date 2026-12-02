import test from 'node:test';
import assert from 'node:assert/strict';
import { materializeSuccessor, successorDigest } from '../scripts/prepare-financial-successor';
function input() {
  const bytes=new Map<string,Uint8Array>();
  const predecessors=Array.from({length:3},(_,index)=>{
    const body={schema:'financial_reconciliation_v1',scope:{organizationId:'org',accountId:'owner',connectionId:'c'+index,providerAccountId:'p'+index},
      authoredAt:'2026-11-30T00:00:00Z',windows:[{freshUntil:'2026-12-01T00:00:00Z'}],
      provenance:{kind:'newly_authored_synthetic',historicalProviderRun:false}};
    const object=Buffer.from(JSON.stringify(body)),payload_hash=successorDigest(object),storage_reference='old/'+index;
    bytes.set(storage_reference,object);
    return {id:'old-'+index,organization_id:'org',connection_id:'c'+index,provider_account_id:'p'+index,source_object_type:'financial_reconciliation_v1',
      storage_reference,payload_hash,byte_size:object.length,deleted_at:null,observed_at:body.authoredAt,ingestion_at:body.authoredAt,metadata:{}};
  });
  return {predecessors,bytes,validityMs:86400000};
}
test('successor uses actual authorship, new identities, new immutable paths and explicit predecessor lineage',()=>{
  const f=input(),before=JSON.stringify(f.predecessors),lower=Date.now(),result=materializeSuccessor(f);
  assert.ok(Date.parse(result.authoredAt)>=lower&&Date.parse(result.authoredAt)<=Date.now());
  assert.equal(Date.parse(result.expiresAt)-Date.parse(result.authoredAt),86400000);
  assert.equal(JSON.stringify(f.predecessors),before);
  for(const [index,record] of result.records.entries()) {
    const bytes=result.objects.get(record.row.storage_reference)!;assert.equal(successorDigest(bytes),record.sha256);
    assert.notEqual(record.row.id,f.predecessors[index].id);assert.notEqual(record.row.payload_hash,f.predecessors[index].payload_hash);
    assert.equal(record.row.observed_at,result.authoredAt);assert.equal(record.row.ingestion_at,undefined);
    assert.equal(record.row.metadata.predecessor_digest_sha256,f.predecessors[index].payload_hash);
    assert.equal(record.row.metadata.predecessor_payload_sha256,undefined);
    const body=JSON.parse(new TextDecoder().decode(bytes));assert.equal(body.predecessor.metadataId,f.predecessors[index].id);
    assert.equal(body.schema,'financial_reconciliation_v1');assert.equal(body.windows[0].freshUntil,result.expiresAt);
  }
});
test('continuity cannot mint a legacy proof longer than 24 hours or reuse altered predecessor bytes',()=>{
  for(const validityMs of [0,-1,86400001,NaN,Infinity,0.5])assert.throws(()=>materializeSuccessor({...input(),validityMs}));
  const f=input();f.bytes.set(f.predecessors[0].storage_reference,Buffer.from('changed'));assert.throws(()=>materializeSuccessor(f));
});
