import {SupabaseCommerceEvidenceStore} from '../commerce/supabase-evidence-store-core';
import {qualifyNext29ShopifyMirror,type QualifiedMirror,type MirrorOrder,type RetainedMirrorEvidence} from './canonical-mirror-cogs';
import type {Scope} from '../../../shared/product-cost-profitability';
type Row=Record<string,any>;
type Repository={request:(path:string)=>Promise<Row[]>;evidenceStore?:Pick<SupabaseCommerceEvidenceStore,'getAuthorized'>};
const sourceIdentity=(o:Row)=>o.evidence_id&&o.source_mapping_id&&o.canonical_order_id&&o.raw_json?.is_test!==true&&o.raw_json?.test!==true;
const accepted=(o:Row)=>sourceIdentity(o)&&!/cancel|void/i.test(o.status??'');
const order=(o:Row):MirrorOrder=>({id:o.canonical_order_id,organizationId:o.organization_id,accountId:o.account_id,businessContextId:o.business_context_id,connectionId:o.connection_id,providerAccountId:o.provider_account_id,providerOrderId:o.provider_order_id,evidenceId:o.evidence_id,currency:o.currency,occurredAt:o.order_ts,platform:o.platform});
/** Internal authenticated repository stage. Never accepts diagnostic relationship lists.
 * A test may substitute the read-only byte transport; metadata, digests, source scope
 * and line references are still independently enforced, not certified by the transport. */
export async function canonicalReportingComposition(scope:Scope&{accountId:string},orders:Row[],mappings:Row[],db:Repository,platform:'all'|'shopify',eventOrderIds:ReadonlySet<string>=new Set()){
 const store=db.evidenceStore??new SupabaseCommerceEvidenceStore();
 const proofs:QualifiedMirror[]=[],unresolved:Row[]=[],pairs=new Map<string,QualifiedMirror>(),conflictedOrigins=new Set<string>();
 const cache=new Map<string,Promise<{e:RetainedMirrorEvidence;body:Row}>>();
 async function source(o:Row){
  if(o.organization_id!==scope.organizationId||o.account_id!==scope.accountId||scope.mode!=='authorized_organization_portfolio'&&o.business_context_id!==scope.businessContextId)throw Error('Foreign canonical source');
  const map=mappings.filter(m=>m.id===o.source_mapping_id&&m.state==='active'&&m.organization_id===o.organization_id&&m.connection_id===o.connection_id&&m.provider_account_id===o.provider_account_id&&m.canonical_object_type==='order'&&m.canonical_object_id===o.canonical_order_id&&m.source_object_id===o.provider_order_id&&(o.platform==='next29'?m.source_object_type==='next29_order':['order','shopify_order'].includes(m.source_object_type)));
  if(map.length!==1)throw Error('Canonical mapping unavailable');
  if(!cache.has(o.evidence_id))cache.set(o.evidence_id,(async()=>{
   const q=new URLSearchParams({id:'eq.'+o.evidence_id,organization_id:'eq.'+o.organization_id,connection_id:'eq.'+o.connection_id,provider_account_id:'eq.'+o.provider_account_id,source_object_id:'eq.'+o.provider_order_id,deleted_at:'is.null',select:'id,organization_id,connection_id,provider_account_id,source_object_type,source_object_id,payload_hash,storage_reference',limit:'2'});
   const rows=await db.request('commerce_evidence_records?'+q);const r=rows[0];
   if(rows.length!==1||r.id!==o.evidence_id||r.organization_id!==o.organization_id||r.connection_id!==o.connection_id||r.provider_account_id!==o.provider_account_id||r.source_object_id!==o.provider_order_id||r.source_object_type!==`${o.platform}_order`||r.payload_hash!==map[0].payload_hash||typeof r.storage_reference!=='string'||!r.storage_reference.startsWith(`commerce-evidence/${o.organization_id}/${o.connection_id}/${o.provider_account_id}/`))throw Error('Canonical evidence unavailable');
   const bytes=await store.getAuthorized({organizationId:o.organization_id,storageReference:r.storage_reference});if(!bytes)throw Error('Canonical bytes unavailable');
   const {createHash}=await import('node:crypto');if(bytes.length>2000000||createHash('sha256').update(bytes).digest('hex')!==r.payload_hash)throw Error('Canonical bytes contradictory');
   const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   return{e:{id:r.id,organizationId:r.organization_id,connectionId:r.connection_id,providerAccountId:r.provider_account_id,sourceObjectType:r.source_object_type,sourceObjectId:r.source_object_id,payloadHash:r.payload_hash,bytes},body};
  })());return cache.get(o.evidence_id)!;
 }
 // Canceled sales remain excluded by the report's sale eligibility, but an
 // independently scoped financial event can still require their original lineage.
 const references=(o:Row):string[]=>Array.isArray(o.raw_json?.lineItems?.nodes)?o.raw_json.lineItems.nodes.flatMap((l:Row)=>Array.isArray(l.customAttributes)?l.customAttributes.filter((a:Row)=>a.key==='_external_reference').map((a:Row)=>a.value):[]):[];
 const eventCopyReferences=new Set(orders.filter(o=>o.platform==='shopify'&&eventOrderIds.has(o.canonical_order_id)).flatMap(references));
 const financiallyReferencedOrigin=(o:Row)=>eventOrderIds.has(o.canonical_order_id)||Array.isArray(o.raw_json?.lines)&&o.raw_json.lines.some((l:Row)=>eventCopyReferences.has(String(l.id)));
 const origins=orders.filter(o=>o.platform==='next29'&&sourceIdentity(o)&&(accepted(o)||financiallyReferencedOrigin(o)));
 // Sale eligibility and financial lineage eligibility are separate. Event-only
 // canceled sources may be proven here, but remain excluded from sale metrics.
 const from=Date.parse(scope.from),to=Date.parse(scope.to);
 const eventOriginLines=new Set(origins.filter(financiallyReferencedOrigin).flatMap(o=>(Array.isArray(o.raw_json?.lines)?o.raw_json.lines:[]).map((l:Row)=>String(l.id))));
 const relevantOriginLines=new Set(origins.filter(o=>financiallyReferencedOrigin(o)||Date.parse(o.order_ts)>=from&&Date.parse(o.order_ts)<to).flatMap(o=>(Array.isArray(o.raw_json?.lines)?o.raw_json.lines:[]).map((l:Row)=>String(l.id))));
 const financialCopy=(o:Row)=>eventOrderIds.has(o.canonical_order_id)||references(o).some(ref=>eventOriginLines.has(ref));
 const relevant=(o:Row)=>{const t=Date.parse(o.order_ts);return t>=from&&t<to||financialCopy(o)||references(o).some(ref=>relevantOriginLines.has(ref));};
 const copies=orders.filter(o=>o.platform==='shopify'&&o.raw_json?.is_test!==true&&o.raw_json?.test!==true&&(!/cancel|void/i.test(o.status??'')||financialCopy(o))&&relevant(o));
 if(copies.length>500)throw Error('Canonical proof read bound exceeded');
 const sourceOnly:Row[]=[];
 // Bound independent retained-byte reads; reduce in input order so duplicate
 // origins and conflicts have exactly the same treatment as the serial reader.
 type Resolution={copy:Row;proof?:QualifiedMirror;native?:true};
 const resolved:Resolution[]=new Array(copies.length);let next=0;
 async function resolve(copy:Row):Promise<Resolution>{try{
  if(!sourceIdentity(copy))throw Error('Incomplete source identity');
  const sc=await source(copy),body=sc.body;
  // Positive provider origin, not merely absence of an external reference.
  if(body.id===copy.provider_order_id&&body.test===false&&body.sourceName==='web'&&(body.currencyCode??body.currentTotalPriceSet?.shopMoney?.currencyCode)===copy.currency&&body.app?.name==='Online Store'&&typeof body.app.id==='string'&&body.lineItems?.pageInfo?.hasNextPage===false&&Array.isArray(body.lineItems.nodes)&&body.lineItems.nodes.every((l:Row)=>Array.isArray(l.customAttributes)&&!l.customAttributes.some((a:Row)=>a.key==='_external_reference')))return{copy,native:true};
  if(body.id!==copy.provider_order_id||body.test!==false||body.app?.name!=='29Next'||!body.app?.id||body.sourceName!==String(body.app.id).split('/').pop())throw Error('Unverified mirror source');
  const refs=body.lineItems?.nodes?.flatMap((l:Row)=>l.customAttributes?.filter((a:Row)=>a.key==='_external_reference').map((a:Row)=>a.value)??[]);
  if(!Array.isArray(refs)||!refs.length)throw Error('Missing original lines');
  const candidates=origins.filter(o=>Array.isArray(o.raw_json?.lines)&&refs.every((ref:string)=>o.raw_json.lines.some((l:Row)=>String(l.id)===ref)));
  if(candidates.length!==1)throw Error('Missing or ambiguous origin');
  const origin=candidates[0],nc=await source(origin),proof=qualifyNext29ShopifyMirror(scope,order(origin),order(copy),nc.e,sc.e);
  return{copy,proof};
 }catch{return{copy};}}
 await Promise.all(Array.from({length:Math.min(6,copies.length)},async()=>{
  while(next<copies.length){const index=next++;resolved[index]=await resolve(copies[index]);}
 }));
 for(const {copy,proof,native} of resolved){
  if(native){sourceOnly.push(copy);continue;}
  if(!proof){unresolved.push(copy);continue;}
  if(pairs.has(proof.origin.id)){conflictedOrigins.add(proof.origin.id);unresolved.push(copy);continue;}
  pairs.set(proof.origin.id,proof);proofs.push(proof);
 }
 // A second copy makes the entire origin/copy set unresolved; do not silently take first.
 for(const p of [...proofs])if(conflictedOrigins.has(p.origin.id)){unresolved.push(copies.find(o=>o.canonical_order_id===p.fulfillment.id)!);pairs.delete(p.origin.id);proofs.splice(proofs.indexOf(p),1);}
 const matchedOrigins=new Set(proofs.map(p=>p.origin.id));
 const other=orders.filter(o=>!['next29','shopify'].includes(o.platform));
 const reported=platform==='all'?[...origins,...sourceOnly,...other]:[...origins.filter(o=>matchedOrigins.has(o.canonical_order_id)),...sourceOnly];
 return{orders:reported,proofs,unresolved,sourceOnly,mirrorOriginIds:matchedOrigins,fulfillmentOrderIds:new Set(proofs.map(p=>p.fulfillment.id)),coverage:'retained_authorized_sources_only' as const};
}
