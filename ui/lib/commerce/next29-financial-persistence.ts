import { stemLabsNext29InsertContext } from "./stem-labs-sales-policy";
import { createHash } from "node:crypto";
import { expandNext29Order, type Next29CanonicalExpansion, type Next29CanonicalRefund } from "../../../api/src/connectors/next29/expansion.ts";
import { SupabaseCommerceEvidenceStore } from "./supabase-evidence-store-core";

type Row = Record<string, unknown>;
export type FinancialRequest = ((path: string, init?: RequestInit) => Promise<Row[]>) & {
  // Injectable read-only storage transport; production uses the existing authorized evidence store.
  readEvidence?: (input: {organizationId:string;storageReference:string}) => Promise<Uint8Array|null>;
};
export type Next29FinancialInput = {
  organizationId: string; connectionId: string; providerAccountId: string;
  canonicalOrderId: string; evidenceId: string; sourceMappingId: string;
  expansion: Next29CanonicalExpansion;
  publicationEligible?: boolean;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const failure = () => new Error("29Next financial persistence: evidence, ownership or identity conflict.");
const eq = (key: string, value: unknown) => `${key}=eq.${encodeURIComponent(String(value))}`;
const object = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
function opaque(v: unknown): asserts v is string { if (typeof v !== "string" || !v.trim() || v.length > 200 || /[\x00-\x1f]/.test(v)) throw failure(); }
function exactly(rows: Row[]) { if (rows.length !== 1) throw failure(); return rows[0]; }
function scope(input: Next29FinancialInput, accountId: string) {
  for (const value of [accountId,input.organizationId,input.connectionId,input.providerAccountId,input.canonicalOrderId,input.evidenceId,input.sourceMappingId]) if (!uuid.test(value)) throw failure();
  return { account_id: accountId, organization_id: input.organizationId, connection_id: input.connectionId, provider_account_id: input.providerAccountId };
}
function filters(fields: Row) { return Object.entries(fields).map(([k,v]) => v === null ? `${k}=is.null` : eq(k,v)).join("&"); }

// Cast at PostgreSQL's output boundary, including mutation acknowledgments.
// JSON numeric tokens have already lost precision by the time response.json() returns.
function projection(table: string) {
  if (table === "commerce_refund_events") return "id,account_id,organization_id,connection_id,provider_account_id,canonical_order_id,evidence_id,source_mapping_id,provider_refund_id,provider_payment_id,amount::text,amount_gross::text,currency,occurred_at";
  if (table === "payment_transactions") return "id,platform,transaction_id,event_type,account_id,workspace_id,parent_transaction_id,order_id,status,amount::text,currency,payment_method,processor,transaction_ts,external_record_id,transaction_event_code,transaction_updated_at,matched_platform_order_id,fee_amount::text,net_amount::text,raw_json";
  return "*";
}
function exactRepresentation(table: string, row: Row) {
  const fields = table === "commerce_refund_events" ? ["amount","amount_gross"] : table === "payment_transactions" ? ["amount","fee_amount","net_amount"] : [];
  for (const field of fields) {
    const value=row[field];
    if (value !== null && (typeof value !== "string" || decimal(value) === null)) throw failure();
  }
}

async function lineage(request: FinancialRequest, input: Next29FinancialInput, accountId: string) {
  const identity = scope(input,accountId);
  const orderIdentity = {...identity,workspace_id:input.organizationId,canonical_order_id:input.canonicalOrderId,source_mapping_id:input.sourceMappingId,evidence_id:input.evidenceId};
  const order = exactly(await request(`platform_orders?${filters(orderIdentity)}&select=platform,platform_order_id,provider_order_id,order_id,account_id,organization_id,workspace_id,connection_id,provider_account_id,canonical_order_id,source_mapping_id,evidence_id&limit=2`));
  for (const [key,value] of Object.entries(orderIdentity)) if (order[key] !== value) throw failure();
  if (order.platform !== "next29") throw failure();
  opaque(order.platform_order_id); opaque(order.provider_order_id);
  const providerScope = {organization_id:input.organizationId,connection_id:input.connectionId,provider_account_id:input.providerAccountId};
  const mapping = exactly(await request(`commerce_source_mappings?${filters({...providerScope,id:input.sourceMappingId,canonical_object_id:input.canonicalOrderId,canonical_object_type:"order",source_object_type:"next29_order",source_object_id:order.provider_order_id})}&select=id,organization_id,connection_id,provider_account_id,canonical_object_id,canonical_object_type,source_object_type,source_object_id,payload_hash&limit=2`));
  const evidence = exactly(await request(`commerce_evidence_records?${filters({...providerScope,id:input.evidenceId,source_object_type:"next29_order",source_object_id:order.provider_order_id})}&deleted_at=is.null&select=id,organization_id,connection_id,provider_account_id,source_object_type,source_object_id,payload_hash,storage_reference,deleted_at&limit=2`));
  for (const row of [mapping,evidence]) for (const [key,value] of Object.entries(providerScope)) if (row[key] !== value) throw failure();
  if (mapping.id !== input.sourceMappingId || mapping.canonical_object_id !== input.canonicalOrderId || mapping.canonical_object_type !== "order" || mapping.source_object_type !== "next29_order" || evidence.id !== input.evidenceId || evidence.source_object_type !== "next29_order" || evidence.deleted_at || mapping.source_object_id !== order.provider_order_id || evidence.source_object_id !== order.provider_order_id || !/^[0-9a-f]{64}$/i.test(String(evidence.payload_hash)) || evidence.payload_hash !== mapping.payload_hash) throw failure();
  return {identity,order,evidence};
}

/** No merge-upsert: both unique indexes must agree on an already scoped identity.
 * A single insert race may be reconciled by an exact read; no blind retry occurs.
 */
async function persist(request: FinancialRequest, table: string, identity: Row, body: Row, validate: (row: Row) => void | Promise<void>, replay?: (row: Row) => {body:Row;guards:Row}|null, writeIdentity: Row | ((row:Row)=>Row) = identity) {
  const path = `${table}?${filters(identity)}`;
  const select=projection(table);
  const verify=async (row:Row)=>{exactRepresentation(table,row);await validate(row);};
  const lookup = async () => {
    const rows = await request(`${path}&select=${select}&limit=2`);
    if (rows.length > 1) throw failure();
    if (rows[0]) await verify(rows[0]);
    return rows[0];
  };
  let existing = await lookup();
  if (!existing) {
    try {
      const inserted = exactly(await request(`${table}?select=${select}`,{method:"POST",body:JSON.stringify(body)}));
      await verify(inserted);
      return;
    } catch (error) {
      if (object(error).databaseCode !== "23505") throw error;
      existing = await lookup();
      if (!existing) throw failure(); // external-record collision, foreign scope, or legacy provenance
    }
  }
  const plan = replay ? replay(existing) : {body,guards:{}};
  if (plan === null) return; // immutable, already verified projection: no mutation is needed
  // platform_orders retains its legacy bigint PK; financial tables use UUIDs.
  if (typeof existing.id !== "string" && !(typeof existing.id === "number" && Number.isSafeInteger(existing.id) && existing.id > 0)) throw failure();
  opaque(String(existing.id));
  // Never update ownership/primary identity. Preserve historical scoped refund IDs.
  const {id: _newId,...update} = plan.body;
  const patchPath = `${table}?${filters(typeof writeIdentity === "function" ? writeIdentity(existing) : writeIdentity)}&${eq("id",existing.id)}${Object.keys(plan.guards).length ? `&${filters(plan.guards)}` : ""}&select=${select}`;
  if (patchPath.length > 6000) throw failure(); // do not replace a bounded native CAS with an unguarded update
  const updated = exactly(await request(patchPath,{method:"PATCH",body:JSON.stringify(update)}));
  if (updated.id !== existing.id) throw failure();
  await verify(updated);
}

async function priorEvidence(request: FinancialRequest, input: Next29FinancialInput, order: Row, evidenceId: unknown) {
  if (!uuid.test(String(evidenceId))) throw failure();
  if (evidenceId === input.evidenceId) return; // already verified with the current mapping
  const key = {id:evidenceId,organization_id:input.organizationId,connection_id:input.connectionId,provider_account_id:input.providerAccountId,source_object_type:"next29_order",source_object_id:order.provider_order_id};
  const row = exactly(await request(`commerce_evidence_records?${filters(key)}&deleted_at=is.null&select=id,organization_id,connection_id,provider_account_id,source_object_type,source_object_id,deleted_at,payload_hash,storage_reference&limit=2`));
  for (const [k,v] of Object.entries(key)) if (row[k] !== v) throw failure();
  if (row.deleted_at || !/^[0-9a-f]{64}$/i.test(String(row.payload_hash))) throw failure();
  return row;
}

// Decimal equality without rounding database NUMERIC strings through JavaScript Number.
function decimal(value: unknown): string|null {
  if ((typeof value !== "string" && typeof value !== "number") || (typeof value === "number" && !Number.isFinite(value))) return null;
  const m = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!m) return null;
  let digits = (m[2]+(m[3]||"")).replace(/^0+/,"");
  if (!digits) return "0";
  let exponent = Number(m[4]||0)-(m[3]||"").length;
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent)>1000) return null;
  while (digits.endsWith("0")) { digits=digits.slice(0,-1); exponent++; }
  return `${m[1]==="-"?"-":""}${digits}e${exponent}`;
}
function time(value: unknown) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw failure();
  return new Date(value).toISOString();
}
function refundTuple(refund: Next29CanonicalRefund) {
  const amount=decimal(refund.amount);
  if (amount===null) throw failure();
  return JSON.stringify([amount,refund.currency,time(refund.occurredAt),Array.from(new Set(refund.transactionIds)).sort()]);
}
async function retainedOrder(request: FinancialRequest, input: Next29FinancialInput, order: Row, evidence: Row) {
  const reference = `commerce-evidence/${input.organizationId}/${input.connectionId}/${input.providerAccountId}/next29_order/${evidence.payload_hash}`;
  if (evidence.storage_reference !== reference) throw failure();
  const read = request.readEvidence ?? (args => new SupabaseCommerceEvidenceStore().getAuthorized(args));
  const bytes = await read({organizationId:input.organizationId,storageReference:reference});
  if (!bytes || bytes.byteLength>2_000_000 || createHash("sha256").update(bytes).digest("hex")!==evidence.payload_hash) throw failure();
  let envelope:Row;
  try { envelope=object(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))); } catch { throw failure(); }
  const payload=object(envelope.payload);
  if (envelope.provider!=="next29" || envelope.resource!=="order" || envelope.sourceObjectId!==order.provider_order_id || String(payload.number??"")!==order.provider_order_id) throw failure();
  return payload;
}
async function retainedRefund(request: FinancialRequest, input: Next29FinancialInput, order: Row, evidence: Row, refundId: string) {
  const payload=await retainedOrder(request,input,order,evidence);
  const refunds=expandNext29Order(payload).refunds.filter(r=>r.providerRefundId===refundId);
  if (refunds.length!==1) throw failure();
  // The existing normalizer's Number contract must not silently round a retained
  // decimal string. Unsupported source precision is a conflict, not a new amount.
  const rawRefunds=Array.isArray(payload.refunds)?payload.refunds.filter(r=>String(object(r).id)===refundId):[];
  if (rawRefunds.length!==1) throw failure();
  const rawRefund=object(rawRefunds[0]);
  const rawAmount=rawRefund.total_refund_amount ?? object(rawRefund.report_values).total_refund_amount;
  if (typeof rawAmount !== "string" || decimal(rawAmount)===null || decimal(rawAmount)!==decimal(refunds[0].amount)) throw failure();
  return refunds[0];
}

/** Keep existing scoped rows on their original platform key. New keys include
 * provider scope because platform_orders_uq is global across Next29 stores.
 */
export async function persistNext29Order(request: FinancialRequest, body: Row, contextPublication = false) {
  const key = Object.fromEntries(["platform","account_id","organization_id","workspace_id","connection_id","provider_account_id","provider_order_id"].map(k => { opaque(body[k]); return [k,body[k]]; }));
  if (body.platform !== "next29" || body.workspace_id !== body.organization_id) throw failure();
  for (const field of ["account_id","organization_id","connection_id","provider_account_id","canonical_order_id","source_mapping_id","evidence_id"]) {
    if (!uuid.test(String(body[field]))) throw failure();
  }
  const stable = {canonical_order_id:body.canonical_order_id,source_mapping_id:body.source_mapping_id};
  const mapping = {id:body.source_mapping_id,organization_id:body.organization_id,connection_id:body.connection_id,
    provider_account_id:body.provider_account_id,canonical_object_type:"order",canonical_object_id:body.canonical_order_id,
    source_object_type:"next29_order",source_object_id:body.provider_order_id};
  const mapped = exactly(await request(`commerce_source_mappings?${filters(mapping)}&select=${Object.keys(mapping).join(",")}&limit=2`));
  for (const [k,v] of Object.entries(mapping)) if (mapped[k] !== v) throw failure();

  const digest = createHash("sha256").update(JSON.stringify([
    body.account_id,body.organization_id,body.connection_id,body.provider_account_id,body.provider_order_id,
  ])).digest("hex");
  // Route only the initial insert. Historic rows and retries keep their stored
  // context, including NULL, for separate reviewed reconciliation.
  if (Object.hasOwn(body, "business_context_id")) throw failure();
  const contextId = contextPublication ? undefined : stemLabsNext29InsertContext(body);
  if (contextId) {
    const expected = {id:contextId,organization_id:body.organization_id,account_id:body.account_id,status:"active"};
    const context = exactly(await request(`tracekit_business_contexts?${filters(expected)}&select=id,organization_id,account_id,status&limit=2`));
    for (const [k,v] of Object.entries(expected)) if (context[k] !== v) throw failure();
  }
  const insert = {...body,...(contextId ? {business_context_id:contextId} : {}),platform_order_id:`next29:scoped:${digest}`};
  await persist(request,"platform_orders",key,insert,row => {
    for (const [k,v] of Object.entries({...key,...stable})) if (row[k] !== v) throw failure();
    opaque(row.platform_order_id);
  },existing => {
    const {platform_order_id:_legacyKey,...update} = body;
    return {body:update,guards:{platform_order_id:existing.platform_order_id,evidence_id:existing.evidence_id}};
  },{...key,...stable});
}

export function next29RefundId(input: Pick<Next29FinancialInput,"organizationId"|"connectionId"|"providerAccountId">, providerRefundId: string) {
  const hash = createHash("sha256").update(JSON.stringify(["next29-refund-v1",input.organizationId,input.connectionId,input.providerAccountId,providerRefundId])).digest("hex");
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-8${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
}

export async function persistNext29Refunds(request: FinancialRequest, accountId: string, input: Next29FinancialInput) {
  if (!input.expansion.refunds.length) return;
  const {identity,order,evidence} = await lineage(request,input,accountId);
  for (const refund of input.expansion.refunds) {
    opaque(refund.providerRefundId);
    if (!refund.occurredAt || !Number.isFinite(Date.parse(refund.occurredAt)) || refund.amount === null || !Number.isFinite(refund.amount) || !refund.currency || !/^[A-Z]{3}$/.test(refund.currency)) throw failure();
    for (const id of refund.transactionIds) opaque(id);
    const paymentIds = Array.from(new Set(refund.transactionIds));
    const authoritative = await retainedRefund(request,input,order,evidence,refund.providerRefundId);
    if (refundTuple(refund)!==refundTuple(authoritative)) throw failure();
    const key = {...identity,canonical_order_id:input.canonicalOrderId,provider_refund_id:refund.providerRefundId};
    const row = {...key,id:next29RefundId(input,refund.providerRefundId),evidence_id:input.evidenceId,source_mapping_id:input.sourceMappingId,provider_payment_id:paymentIds.length === 1 ? paymentIds[0] : null,amount:refund.amount,amount_gross:refund.amount,currency:refund.currency,occurred_at:refund.occurredAt};
    // The complete reference array remains in immutable source evidence; do not flatten it into a first-link guess.
    await persist(request,"commerce_refund_events",key,row,async existing => {
      if (!uuid.test(String(existing.id))) throw failure();
      for (const [k,v] of Object.entries({...key,source_mapping_id:input.sourceMappingId})) if (existing[k] !== v) throw failure();
      const previous = await priorEvidence(request,input,order,existing.evidence_id);
      const oldSource = previous ? await retainedRefund(request,input,order,previous,refund.providerRefundId) : authoritative;
      if (refundTuple(oldSource)!==refundTuple(authoritative) || decimal(existing.amount)!==decimal(authoritative.amount) || decimal(existing.amount_gross)!==decimal(authoritative.amount) || existing.currency!==authoritative.currency || time(existing.occurred_at)!==time(authoritative.occurredAt) || existing.provider_payment_id!==(paymentIds.length===1?paymentIds[0]:null)) throw failure();
      // No independent cross-version ordering rule exists here. Contradictions are not corrections.
    },()=>null);
  }
}

export async function persistNext29Payments(request: FinancialRequest, accountId: string, input: Next29FinancialInput) {
  if (!input.expansion.transactions.length) return;
  const {order,evidence} = await lineage(request,input,accountId);
  let retained:Promise<Row>|undefined;
  for (const tx of input.expansion.transactions) {
    // The normalized Next29 contract supplies no fee/net observations. A new financial
    // observation needs its own validated evidence/ordering contract, not an extra JS field.
    for (const key of ["fee_amount","net_amount","feeAmount","netAmount","financialEvidence","financial_completeness"]) if (Object.prototype.hasOwnProperty.call(tx,key)) throw failure();
    opaque(tx.providerTransactionId);
    const eventType = tx.type || "transaction"; opaque(eventType);
    // A provider reference can name both a debit and its refund. It is not an
    // event identifier. Qualify that exact parent/child pair before using a
    // scoped event reference; leave all existing stored identities unchanged.
    const shared = tx.externalId === null ? [] : input.expansion.transactions.filter(t => t.externalId === tx.externalId);
    let externalRecordId = tx.externalId;
    if (shared.length > 1) {
      const debit=shared.find(t=>t.type==="debit"), refund=shared.find(t=>t.type==="refund");
      if(shared.length!==2 || !debit || !refund || debit.providerTransactionId===refund.providerTransactionId ||
          refund.parentTransactionId!==debit.providerTransactionId || debit.status!=="succeeded" || refund.status!=="succeeded" ||
          !debit.currency || debit.currency!==refund.currency) throw failure();
      opaque(tx.externalId);
      const payload=await (retained??=retainedOrder(request,input,order,evidence));
      const authoritative=expandNext29Order(payload).transactions;
      for(const event of shared) {
        const matches=authoritative.filter(t=>t.providerTransactionId===event.providerTransactionId && t.type===event.type);
        if(matches.length!==1 || JSON.stringify(matches[0])!==JSON.stringify(event)) throw failure();
      }
      const peers:Row[]=[];
      for(const field of ["external_record_id","raw_json->>provider_external_id"]) {
        const rows=await request(`payment_transactions?${filters({platform:"next29",account_id:accountId,[field]:tx.externalId})}&select=${projection("payment_transactions")}&limit=3`);
        if(rows.length>2) throw failure();
        for(const row of rows) if(!peers.some(p=>p.id===row.id)) peers.push(row);
      }
      for(const row of peers) {
        const raw=object(row.raw_json), event=shared.find(t=>t.providerTransactionId===row.transaction_id && t.type===row.event_type);
        exactRepresentation("payment_transactions",row);
        if(!event || !uuid.test(String(row.id)) || row.platform!=="next29" || row.account_id!==accountId || row.workspace_id!==input.organizationId ||
            row.matched_platform_order_id!==order.platform_order_id || row.order_id!==(order.order_id??order.provider_order_id) ||
            row.parent_transaction_id!==event.parentTransactionId || row.currency!==event.currency || decimal(row.amount)!==decimal(event.amount)) throw failure();
        const eventReference="next29:event:"+createHash("sha256").update(JSON.stringify([accountId,input.organizationId,input.connectionId,input.providerAccountId,event.providerTransactionId,event.type])).digest("hex");
        if((row.external_record_id!==tx.externalId && !(row.external_record_id===eventReference && raw.provider_external_id===tx.externalId)) ||
            (Object.hasOwn(raw,"provider_external_id") && raw.provider_external_id!==tx.externalId)) throw failure();
        for(const [key,value] of Object.entries({organization_id:input.organizationId,connection_id:input.connectionId,provider_account_id:input.providerAccountId,canonical_order_id:input.canonicalOrderId,source_mapping_id:input.sourceMappingId})) if(raw[key]!==value) throw failure();
        await priorEvidence(request,input,order,raw.evidence_id);
      }
      externalRecordId="next29:event:"+createHash("sha256").update(JSON.stringify([accountId,input.organizationId,input.connectionId,input.providerAccountId,tx.providerTransactionId,eventType])).digest("hex");
    }
    const eventKey = {platform:"next29",account_id:accountId,transaction_id:tx.providerTransactionId,event_type:eventType};
    const key = {...eventKey,workspace_id:input.organizationId};
    const provenance = {organization_id:input.organizationId,connection_id:input.connectionId,provider_account_id:input.providerAccountId,canonical_order_id:input.canonicalOrderId};
    let legacy=false;
    const guards = {...key,external_record_id:tx.externalId,matched_platform_order_id:order.platform_order_id,...Object.fromEntries(Object.entries({...provenance,source_mapping_id:input.sourceMappingId}).map(([k,v]) => [`raw_json->>${k}`,v]))};
    const body = {...key,parent_transaction_id:tx.parentTransactionId,order_id:order.order_id ?? order.provider_order_id,status:tx.status,amount:tx.amount,currency:tx.currency,payment_method:tx.paymentMethod,processor:tx.gatewayName,transaction_ts:tx.occurredAt,external_record_id:externalRecordId,transaction_event_code:tx.type,transaction_updated_at:tx.occurredAt,matched_platform_order_id:order.platform_order_id,
      fee_amount:null,net_amount:null,
      raw_json:{provider:"next29",...provenance,evidence_id:input.evidenceId,source_mapping_id:input.sourceMappingId,...(shared.length>1?{provider_external_id:tx.externalId}:{}),financial_completeness:{fee:"unavailable",net:"unavailable"},network_transaction_id:tx.networkTransactionId,auth_code_present:Boolean(tx.authCode),is_disputed:tx.isDisputed,is_external:tx.isExternal,is_test:tx.isTest}};
    await persist(request,"payment_transactions",eventKey,body,async row => {
      if (!uuid.test(String(row.id))) throw failure();
      for (const [k,v] of Object.entries(key)) if (row[k] !== v) throw failure();
      const raw = object(row.raw_json);
      if ((row.external_record_id !== tx.externalId && !(shared.length>1 && row.external_record_id===externalRecordId && raw.provider_external_id===tx.externalId)) ||
          (Object.hasOwn(raw,"provider_external_id") && raw.provider_external_id!==tx.externalId) || row.matched_platform_order_id !== order.platform_order_id ||
          row.order_id !== body.order_id || row.parent_transaction_id !== tx.parentTransactionId) throw failure();
      const lineageKeys=[...Object.keys(provenance),"source_mapping_id","evidence_id"];
      if (lineageKeys.every(k=>!Object.hasOwn(raw,k))) {
        // The original shared Next29 writer emitted only these observation flags.
        // Adopt no partial/foreign provenance or unrecognized financial metadata.
        const flags=["is_test","is_disputed","is_external","auth_code_present"];
        if (raw.provider!=="next29" || Object.keys(raw).some(k=>!["provider","network_transaction_id",...flags].includes(k)) ||
            flags.some(k=>typeof raw[k]!=="boolean") || !(raw.network_transaction_id===null || typeof raw.network_transaction_id==="string")) throw failure();
        const payload=await (retained??=retainedOrder(request,input,order,evidence));
        const source=Array.isArray(payload.transactions) ? payload.transactions.map(object).filter(t=>String(t.id)==tx.providerTransactionId && (t.type||"transaction")===eventType) : [];
        const authoritative=expandNext29Order(payload).transactions.filter(t=>t.providerTransactionId===tx.providerTransactionId && (t.type||"transaction")===eventType);
        if (source.length!==1 || authoritative.length!==1 || JSON.stringify(authoritative[0])!==JSON.stringify(tx) ||
            (source[0].amount!==null && source[0].amount!==undefined && (typeof source[0].amount!=="string" || decimal(source[0].amount)!==decimal(tx.amount))) ||
            decimal(row.amount)!==decimal(tx.amount) || row.currency!==tx.currency) throw failure();
        legacy=true;
      } else {
        for (const [k,v] of Object.entries(provenance)) if (raw[k] !== v) throw failure();
        if (raw.source_mapping_id !== input.sourceMappingId || !uuid.test(String(raw.evidence_id))) throw failure();
        await priorEvidence(request,input,order,raw.evidence_id);
      }
    },existing => {
      if (tx.amount!==null && existing.amount!==null && decimal(tx.amount)!==decimal(existing.amount)) throw failure();
      if (tx.currency!==null && existing.currency!==null && tx.currency!==existing.currency) throw failure();
      // Defaults belong to INSERT only. Preserve fee/net and enriched JSON (including
      // its original financial provenance/completeness) verbatim on missing-evidence replay.
      const {fee_amount:_fee,net_amount:_net,raw_json:_raw,...update}=body;
      (update as Row).external_record_id=existing.external_record_id;
      if (legacy) (update as Row).raw_json={...object(existing.raw_json),...body.raw_json};
      if (tx.amount===null) delete (update as Row).amount;
      if (tx.currency===null) delete (update as Row).currency;
      const guards:Row={};
      for (const field of ["amount","currency","fee_amount","net_amount","raw_json","order_id","parent_transaction_id"]) {
        if (existing[field]===undefined) throw failure();
        guards[field]=field==="raw_json" && existing[field]!==null ? JSON.stringify(existing[field]) : existing[field];
      }
      return {body:update,guards};
    },existing=>legacy ? {...key,external_record_id:existing.external_record_id,matched_platform_order_id:order.platform_order_id,
      ...Object.fromEntries([...Object.keys(provenance),"source_mapping_id","evidence_id"].map(k=>[`raw_json->>${k}`,null]))} : {...guards,external_record_id:existing.external_record_id});
  }
}
