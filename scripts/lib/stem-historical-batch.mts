import { createHash } from 'node:crypto';
import { normalizeNext29Order } from '../../api/src/connectors/next29/normalize.ts';
import { stemLabsSalesPolicy as scope } from '../../ui/lib/commerce/stem-labs-sales-policy.ts';

export const sha = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const prefix = `commerce-evidence/${scope.organizationId}/${scope.connectionId}/${scope.providerAccountId}/next29_order/`;
export function metadataExclusion(c: any): string | null {
  if(c.provider_order_id === '100861') return 'prior_pilot_closed_do_not_retrieve';
  if(c.is_test !== false) return 'test';
  if(c.status_norm !== 'completed' || /cancel|void/i.test(c.status)) return 'ineligible_status';
  if(c.source_run_status !== 'completed') return 'order_run_not_completed';
  if(c.exact_source_lineage !== true || c.workspace_id !== scope.organizationId || c.business_context_id !== null) return 'source_or_tenant_conflict';
  const a=c.customer_associations;
  if(!Array.isArray(a)||a.length!==1) return 'ambiguous_customer';
  const p=a[0], e=p.identity_evidence;
  if(e?.source_object_id==='100861') return 'prior_pilot_object_closed_do_not_retrieve';
  if(p.person_status!=='active'||p.identity_status!=='observed'||p.person_organization!==scope.organizationId||p.person_workspace!==scope.organizationId||p.foreign_source_memberships!==0||c.stored_person_id!==null&&c.stored_person_id!==p.person_id) return 'customer_conflict';
  if(!e||e.id!==p.identity_evidence_id||e.deleted_at!==null||e.organization_id!==scope.organizationId||e.connection_id!==scope.connectionId||e.provider_account_id!==scope.providerAccountId||e.source_object_type!=='next29_order'||e.source_run_status!=='completed'||e.source_run_scope_matches!==true) return 'identity_evidence_unqualified';
  for(const [hash,value] of [[c.payload_hash,c.mapping_hash],[e.payload_hash,e.payload_hash]]) if(!/^[a-f0-9]{64}$/.test(hash)||hash!==value) return 'invalid_hash';
  if(c.storage_reference!==prefix+c.payload_hash||e.storage_reference!==prefix+e.payload_hash) return 'invalid_storage_reference';
  if(!/^[a-f0-9]{64}$/.test(c.provider_customer_id_sha256)) return 'missing_provider_customer';
  for(const hash of [c.full_order_preimage_sha256,c.mapping_preimage_sha256,c.evidence_preimage_sha256,c.run_preimage_sha256,p.person_preimage_sha256,p.identity_preimage_sha256,p.membership_preimage_sha256,e.evidence_preimage_sha256,e.run_preimage_sha256]) if(!/^[a-f0-9]{64}$/.test(hash)) return 'missing_conflict_guard';
  return null;
}
function envelope(meta:any, bytes:Uint8Array, customerHash:string) {
  if(bytes.length>2_000_000||bytes.length!==meta.byte_size||sha(bytes)!==meta.payload_hash) throw Error('retained_bytes_mismatch');
  let e:any; try{e=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('invalid_envelope');}
  if(e.provider!=='next29'||e.resource!=='order'||String(e.sourceObjectId)!==meta.source_object_id||!Number.isFinite(Date.parse(e.observedAt))||!e.payload?.user?.id||sha(String(e.payload.user.id))!==customerHash) throw Error('provider_identity_mismatch');
  if([e.payload.is_test,e.payload.test].some(v=>v===true||v==='true')) throw Error('retained_test');
  const n=normalizeNext29Order(e.payload);
  if(n.sourceObjectId!==meta.source_object_id) throw Error('provider_order_mismatch');
  return n;
}
export function verifyBatchCandidate(c:any, orderBytes:Uint8Array, identityBytes:Uint8Array) {
  const reason=metadataExclusion(c);if(reason)throw Error(reason);
  const p=c.customer_associations[0];
  const n=envelope({...c,source_object_id:c.provider_order_id},orderBytes,c.provider_customer_id_sha256);
  if(n.statusNorm!=='completed'||Date.parse(n.orderTs)!==Date.parse(c.order_ts))throw Error('normalized_order_mismatch');
  envelope(p.identity_evidence,identityBytes,c.provider_customer_id_sha256);
  return {order_id:c.id,provider_order_id:c.provider_order_id,canonical_order_id:c.canonical_order_id,person_id:p.person_id,evidence_id:c.evidence_id,identity_evidence_id:p.identity_evidence_id,payload_sha256:c.payload_hash,identity_payload_sha256:p.identity_evidence.payload_hash,metadata_guard_sha256:sha(JSON.stringify(c)),order_preimage_sha256:c.full_order_preimage_sha256,byte_verified:true,publication_authorized:false};
}
export async function verifyCohort(rows:any[],read:(e:any)=>Promise<Uint8Array>) {
  const verified:any[]=[],excluded:any[]=[];
  const ordered=[...rows].sort((a,b)=>([1560775,1560776].includes(b.id)?1:0)-([1560775,1560776].includes(a.id)?1:0)||a.id-b.id);
  const counts=new Map<string,number>();
  for(const c of rows)for(const key of [`row:${c.id}`,`provider:${c.provider_order_id}`,`canonical:${c.canonical_order_id}`])counts.set(key,(counts.get(key)||0)+1);
  for(const c of ordered){
    const reason=metadataExclusion(c)||([`row:${c.id}`,`provider:${c.provider_order_id}`,`canonical:${c.canonical_order_id}`].some(k=>counts.get(k)!==1)?'duplicate_order_identity':null);
    if(reason){excluded.push({order_id:c.id,reason});continue;}
    try {const e=c.customer_associations[0].identity_evidence;const ob=await read(c);const ib=e.id===c.evidence_id?ob:await read(e);verified.push(verifyBatchCandidate(c,ob,ib));}
    catch(error){const allowed=['retained_bytes_mismatch','invalid_envelope','provider_identity_mismatch','retained_test','provider_order_mismatch','normalized_order_mismatch'];const code=error instanceof Error&&allowed.includes(error.message)?error.message:'private_object_unavailable_or_invalid';excluded.push({order_id:c.id,reason:code});}
  }
  return {verified,excluded,verified_orders:verified.length,verified_people:new Set(verified.map(x=>x.person_id)).size,approved_rows:0,activation_ready:false};
}
