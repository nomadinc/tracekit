import {sha,metadataExclusion} from './stem-historical-batch.mts';

/** Reuses sealed byte proofs only; no network or provider payload access. */
export function recheckHistoricalReceipt(receipt:any,original:any,current:any,multiplicity:any[]) {
  const fail=()=>{throw Error('Receipt or metadata proof binding invalid');};
  if(receipt.schema_version!==1||sha(JSON.stringify(original.rows))!==receipt.metadata_sha256||!Array.isArray(receipt.verified)||!Array.isArray(receipt.excluded)||receipt.publication_authorized===true||receipt.approved_rows!==0)fail();
  const originalMap=new Map(original.rows.map((c:any)=>[c.id,c]));
  const currentMap=new Map(current.rows.map((c:any)=>[c.id,c]));
  const multi=new Map(multiplicity.map((c:any)=>[c.id,c]));
  const ids=receipt.verified.map((v:any)=>v.order_id),excludedIds=receipt.excluded.map((v:any)=>v.order_id);
  if(originalMap.size!==original.rows.length||current.rows.length!==original.rows.length||multiplicity.length!==original.rows.length||[...ids,...excludedIds].some(id=>!originalMap.has(id))||new Set([...ids,...excludedIds]).size!==original.rows.length||ids.length+excludedIds.length!==original.rows.length||receipt.verified_orders!==ids.length||receipt.verified_people!==new Set(receipt.verified.map((v:any)=>v.person_id)).size||currentMap.size!==originalMap.size||multi.size!==originalMap.size||[...originalMap.keys()].some(id=>!currentMap.has(id)||!multi.has(id)))fail();
  const verified:any[]=[],excluded=[...receipt.excluded],guards:any[]=[];
  for(const v of receipt.verified){
    const old:any=originalMap.get(v.order_id),fresh:any=currentMap.get(v.order_id),p=old?.customer_associations?.[0];
    if(!old||metadataExclusion(old)||!v.byte_verified||v.publication_authorized!==false||v.metadata_guard_sha256!==sha(JSON.stringify(old))||v.order_preimage_sha256!==old.full_order_preimage_sha256||v.provider_order_id!==old.provider_order_id||v.canonical_order_id!==old.canonical_order_id||v.person_id!==p.person_id||v.evidence_id!==old.evidence_id||v.identity_evidence_id!==p.identity_evidence_id||v.payload_sha256!==old.payload_hash||v.identity_payload_sha256!==p.identity_evidence.payload_hash)fail();
    const changes=Object.keys(old).filter(k=>JSON.stringify(old[k])!==JSON.stringify(fresh[k]));
    const m:any=multi.get(v.order_id),reason=metadataExclusion(fresh)||(m.canonical_matches!==1||m.provider_matches!==1?'duplicate_current_source':null)||(changes.length?'current_metadata_changed':null);
    if(reason){excluded.push({order_id:v.order_id,provider_order_id:v.provider_order_id,reason,changed_fields:changes,prior_guard_sha256:v.metadata_guard_sha256,current_guard_sha256:sha(JSON.stringify(fresh))});continue;}
    verified.push(v);guards.push(fresh);
  }
  return {schema_version:1,rechecked_at:current.read_at,original_verified_at:receipt.verified_at,original_metadata_sha256:receipt.metadata_sha256,current_metadata_sha256:sha(JSON.stringify(current.rows)),current_metadata_rechecked:true,byte_verified_orders:receipt.verified_orders,verified_orders:verified.length,verified_people:new Set(verified.map(v=>v.person_id)).size,excluded_count:excluded.length,newly_excluded_count:excluded.length-receipt.excluded.length,verified,excluded,guards,approved_rows:0,activation_ready:false,writer_hold_enforced:false,publication_authorized:false,storage_gets_during_recheck:0,pilot_receipt_separate:true};
}
