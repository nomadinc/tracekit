import {createHash} from 'node:crypto';
import type {Scope, OrderProfitability} from '../../../shared/product-cost-profitability';
/** Internal read composition only. No route, writer, persisted alias or SKU fallback. */
export type MirrorOrder = {
  id:string; organizationId:string; accountId:string; businessContextId:string|null;
  connectionId:string; providerAccountId:string; providerOrderId:string;
  evidenceId:string; currency:string; occurredAt:string; platform:'next29'|'shopify';
};
export type RetainedMirrorEvidence = {
  id:string; organizationId:string; connectionId:string; providerAccountId:string;
  sourceObjectType:'next29_order'|'shopify_order'; sourceObjectId:string;
  payloadHash:string; bytes:Uint8Array;
};
type Row=Record<string,any>;
const issued=new WeakSet<object>();
const mark:unique symbol=Symbol('internal_verified_mirror');
export type QualifiedMirror = {
  readonly [mark]:true; readonly origin:Readonly<MirrorOrder>; readonly fulfillment:Readonly<MirrorOrder>;
  readonly lines:readonly Readonly<{originLineId:string;fulfillmentLineId:string;originQuantity:string;fulfillmentQuantity:string}>[];
  readonly fulfillmentCoverage:'complete'|'partial'; readonly originEvidenceHash:string; readonly fulfillmentEvidenceHash:string;
};
function fail():never{throw Error('Unqualified canonical mirror evidence');}
function object(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))fail();return v as Row;}
function id(v:unknown):string{if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)return String(v);if(typeof v==='string'&&/^[0-9]+$/.test(v))return v;return fail();}
function quantity(v:unknown):string{const s=id(v);if(BigInt(s)<BigInt(1)||BigInt(s)>BigInt(Number.MAX_SAFE_INTEGER))fail();return s;}
function inScope(s:Scope&{accountId:string},o:MirrorOrder){
  if(!s.organizationId||!s.accountId||o.organizationId!==s.organizationId||o.accountId!==s.accountId||!o.id||!o.connectionId||!o.providerAccountId||!o.evidenceId||!Number.isFinite(Date.parse(o.occurredAt)))fail();
  if(s.mode==='authorized_organization_portfolio'){if(s.businessContextId!==null)fail();}
  else if(!s.businessContextId||o.businessContextId!==s.businessContextId)fail();
}
function read(o:MirrorOrder,e:RetainedMirrorEvidence):Row{
  if(e.id!==o.evidenceId||e.organizationId!==o.organizationId||e.connectionId!==o.connectionId||e.providerAccountId!==o.providerAccountId||e.sourceObjectId!==o.providerOrderId||e.sourceObjectType!==`${o.platform}_order`||!/^[a-f0-9]{64}$/.test(e.payloadHash)||e.bytes.length>2_000_000||createHash('sha256').update(e.bytes).digest('hex')!==e.payloadHash)fail();
  let p:Row;try{p=object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(e.bytes)));}catch{return fail();}
  if(o.platform==='next29'){
    if(p.provider!=='next29'||p.resource!=='order'||p.sourceObjectId!==o.providerOrderId)fail();
    p=object(p.payload);if(id(p.number)!==o.providerOrderId||p.currency!==o.currency||p.is_test!==false)fail();
  }else if(p.id!==o.providerOrderId||p.test!==false||(p.currencyCode??p.currentTotalPriceSet?.shopMoney?.currencyCode)!==o.currency)fail();
  return p;
}
/** Evidence metadata must come from the existing authorized repository, bytes from
 * protected custody. The browser and diagnostic hash lists are never an input. */
export function qualifyNext29ShopifyMirror(s:Scope&{accountId:string},origin:MirrorOrder,fulfillment:MirrorOrder,originEvidence:RetainedMirrorEvidence,fulfillmentEvidence:RetainedMirrorEvidence):QualifiedMirror{
  inScope(s,origin);inScope(s,fulfillment);
  if(origin.platform!=='next29'||fulfillment.platform!=='shopify'||origin.id===fulfillment.id||origin.connectionId===fulfillment.connectionId||origin.providerAccountId===fulfillment.providerAccountId||origin.currency!==fulfillment.currency||!['USD','GBP','EUR'].includes(origin.currency))fail();
  const n=read(origin,originEvidence),shop=read(fulfillment,fulfillmentEvidence);
  if(!Array.isArray(n.lines)||!n.lines.length||!Array.isArray(shop.lineItems?.nodes)||!shop.lineItems.nodes.length||shop.lineItems.pageInfo?.hasNextPage!==false)fail();
  const original=new Map<string,Row>();
  for(const v of n.lines){const l=object(v),key=id(l.id);if(original.has(key)||l.currency!=null&&l.currency!==origin.currency)fail();quantity(l.quantity);original.set(key,l);}
  const seen=new Set<string>(),shopSeen=new Set<string>();
  const lines=shop.lineItems.nodes.map((v:unknown)=>{
    const l=object(v);if(typeof l.id!=='string'||!/^gid:\/\/shopify\/LineItem\/[0-9]+$/.test(l.id)||shopSeen.has(l.id)||!l.product?.id||!l.variant?.id||!Array.isArray(l.customAttributes))fail();shopSeen.add(l.id);
    const refs=l.customAttributes.filter((a:Row)=>a?.key==='_external_reference');if(refs.length!==1)fail();
    const key=id(refs[0].value),source=original.get(key);if(!source||seen.has(key))fail();seen.add(key);
    const oq=quantity(source.quantity),fq=quantity(l.quantity);if(BigInt(fq)>BigInt(oq))fail();
    // SKU is deliberately not consulted: the explicit original line reference
    // supplies identity in this branch only. Ordinary Shopify qualification is unchanged.
    return Object.freeze({originLineId:key,fulfillmentLineId:l.id,originQuantity:oq,fulfillmentQuantity:fq});
  });
  const complete=seen.size===original.size&&lines.every((l:{originQuantity:string;fulfillmentQuantity:string})=>l.originQuantity===l.fulfillmentQuantity);
  const proof=Object.freeze({[mark]:true as const,origin:Object.freeze({...origin}),fulfillment:Object.freeze({...fulfillment}),lines:Object.freeze(lines),fulfillmentCoverage:complete?'complete' as const:'partial' as const,originEvidenceHash:originEvidence.payloadHash,fulfillmentEvidenceHash:fulfillmentEvidence.payloadHash});
  issued.add(proof);return proof;
}
/** One result per originating economic sale. Uses the unchanged cost engine's
 * authorized origin result, never re-prices with Shopify rules or fulfillment qty.
 * Partial fulfillment is explicit; it does not rewrite the originating sale quantity.
 * The existing report must keep unresolved and independent Shopify branches intact. */
export function canonicalMirrorCostGroups(s:Scope&{accountId:string},proofs:readonly QualifiedMirror[],originCosts:ReadonlyMap<string,OrderProfitability>){
  if(!Number.isFinite(Date.parse(s.from))||!Number.isFinite(Date.parse(s.to))||Date.parse(s.from)>=Date.parse(s.to))fail();
  const origins=new Map<string,QualifiedMirror>(),copies=new Set<string>();
  for(const p of proofs){
    if(!issued.has(p))fail();inScope(s,p.origin);inScope(s,p.fulfillment);
    if(origins.has(p.origin.id)||copies.has(p.fulfillment.id))fail(); // multiple copies/split fulfilments require separate acceptance
    origins.set(p.origin.id,p);copies.add(p.fulfillment.id);
  }
  return Array.from(origins.values()).filter(p=>Date.parse(p.origin.occurredAt)>=Date.parse(s.from)&&Date.parse(p.origin.occurredAt)<Date.parse(s.to)).map(p=>{
    const c=originCosts.get(p.origin.id);
    if(c&&(c.orderId!==p.origin.id||c.currency!==p.origin.currency))fail();
    return {economicOrderId:p.origin.id,fulfillmentOrderId:p.fulfillment.id,currency:p.origin.currency,recognizedAt:p.origin.occurredAt,
      cogs:c?{...c.cogs,reasons:[...c.cogs.reasons]}:{amount:null,state:'unavailable' as const,reasons:['origin_cost_unavailable']},
      costRuleIds:c?[...c.ruleIds]:[],fulfillmentCoverage:p.fulfillmentCoverage,lines:p.lines,
      attribution:'unmatched_unless_independently_verified' as const};
  });
}
