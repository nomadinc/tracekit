import { createHash } from 'node:crypto';
import { normalizeNext29Order } from '../../../api/src/connectors/next29/normalize.ts';
import { stemLabsSalesPolicy as scope } from './stem-labs-sales-policy';

const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
/** Offline review only. Byte proof never authorizes or performs a publication. */
export function verifyStemHistoricalProof(candidate:Record<string,any>,bytes:Uint8Array) {
  const fail=()=>{throw Error(`Historical order ${candidate.id}: source proof unavailable or contradictory.`);};
  const prefix=`commerce-evidence/${scope.organizationId}/${scope.connectionId}/${scope.providerAccountId}/next29_order/`;
  if(bytes.length>2_000_000||bytes.length!==candidate.byte_size||sha(bytes)!==candidate.payload_hash||candidate.payload_hash!==candidate.mapping_hash||candidate.storage_reference!==prefix+candidate.payload_hash||candidate.exact_source_lineage!==true||candidate.is_test!==false||candidate.status_norm!=='completed'||/cancel|void/i.test(candidate.status)||candidate.source_run_status!=='completed'||candidate.business_context_id!==null||candidate.workspace_id!==scope.organizationId)fail();
  const people=candidate.customer_associations;
  if(!Array.isArray(people)||people.length!==1)fail();
  const person=people[0];
  if(person.person_status!=='active'||person.identity_status!=='observed'||person.person_organization!==scope.organizationId||person.person_workspace!==scope.organizationId||person.foreign_source_memberships!==0||person.identity_evidence_id!==candidate.evidence_id||candidate.stored_person_id!==null&&candidate.stored_person_id!==person.person_id)fail();
  let envelope:any;try{envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail();}
  if(envelope.provider!=='next29'||envelope.resource!=='order'||String(envelope.sourceObjectId)!==candidate.provider_order_id||!Number.isFinite(Date.parse(envelope.observedAt))||!envelope.payload?.user?.id)fail();
  if(sha(String(envelope.payload.user.id))!==candidate.provider_customer_id_sha256||[envelope.payload.test,envelope.payload.is_test].some(v=>v===true||v==='true'))fail();
  let normalized;try{normalized=normalizeNext29Order(envelope.payload);}catch{fail();}
  if(normalized!.sourceObjectId!==candidate.provider_order_id||normalized!.statusNorm!=='completed'||Date.parse(normalized!.orderTs)!==Date.parse(candidate.order_ts))fail();
  return {order_id:candidate.id,provider_order_id:candidate.provider_order_id,person_id:person.person_id,evidence_id:candidate.evidence_id,payload_sha256:candidate.payload_hash,byte_size:bytes.length,order_and_identity_bytes_verified:true,activation_ready:false,remaining:['independent proof acceptance','fresh writer-held row/relation CAS','exact route/cohort owner grant']};
}
