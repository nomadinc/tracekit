import { commerceRecord } from "../reporting/commerce-record";
import { assertExplorerReadBody, explorerClientReadScope, explorerClientParams, withExplorerReadMode } from "../identity/explorer-read-scope";
import { readJourneyPages } from "@/lib/reporting/journey-pages";
import { observedAmount } from "@/lib/reporting/observed-money";
import { exactRelatedOrder } from "@/lib/reporting/order-relationship";
import type { OrderRepository } from "./repository";
import type {
  OrderDeepLinkState, OrderDrawerRecord, OrderListFilter, OrderSearchResult,
  OrderSummary, OrderTimelineEvent, OrderWorkspaceSnapshot,
} from "./types";
import { normalizeOrderDeepLink, orderDeepLinkHref } from "./deep-link";
import { withDevelopmentIdentity } from "@/lib/identity/development-state";

type ProductionScope = {
  readMode?: "business_context" | "legacy_organization";
  authenticated: boolean;
  workspaceId: string;
  organizationId: string | null;
  businessContextId: string | null;
  session: any;
};

async function readJson(res: Response) {
  const text = await res.text();
  let body: any = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { message: text.slice(0, 300) }; }
  if (!res.ok || body?.ok === false) throw new Error(body?.message || body?.error || `Order request failed (${res.status})`);
  return body;
}
async function get(path: string) {
  return readJson(await fetch(path, { method: "GET", cache: "no-store", headers: { accept: "application/json" } }));
}
const qs = (scope: ProductionScope, extra: Record<string, unknown> = {}) => {
  const p = explorerClientParams(scope);
  for (const [k,v] of Object.entries(extra)) if (v !== null && v !== undefined && v !== "") p.set(k, String(v));
  return p.toString();
};
const num = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
const when = (v: unknown) => {
  const s = String(v || "").trim(); if (!s) return "Not observed";
  const d = new Date(s); return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" }).format(d) : s;
};
function status(v: unknown): OrderSummary["status"] {
  const s = String(v || "").toLowerCase();
  if (/chargeback|dispute/.test(s)) return "Chargeback";
  if (/refund|return|void|cancel/.test(s)) return "Refunded";
  if (/pending|open/.test(s)) return "Pending";
  return "Paid";
}
function orderId(row: any) { return String(row?.platform_order_id || row?.order_id || row?.id || ""); }
function summary(row: any, customer: any, scope: ProductionScope): OrderSummary {
  if (row?.organization_id !== scope.organizationId
    || row?.workspace_id !== (scope.readMode === "legacy_organization" ? scope.organizationId : scope.workspaceId) || row?.business_context_id !== (scope.readMode === "legacy_organization" ? null : scope.businessContextId)) {
    throw new Error("Order scope is unavailable.");
  }
  const id = orderId(row);
  if (!id) throw new Error("Order identity is unavailable.");
  return {
    id,
    organizationId: scope.organizationId || "",
    offerId: String(row?.everflow_offer_id || row?.offer_id || ""),
    customerId: String(customer?.id || ""),
    number: String(row?.order_id || row?.platform_order_id || id),
    customerName: String(customer?.display_name || customer?.primary_email || (customer?.id ? "Linked customer" : "Customer identity unresolved")),
    customerEmail: String(customer?.primary_email || ""),
    customerPhone: String(customer?.primary_phone || ""),
    sensitiveMasked: true,
    scenario: "Production order",
    date: when(row?.order_ts || row?.created_at),
    status: status(row?.status_norm || row?.status),
    profitStatus: "Estimated",
    profit: null,
    revenue: num(row?.amount ?? row?.gross_amount),
    revenueAvailable: observedAmount(row?.amount ?? row?.gross_amount) !== null,
    currency: row?.currency || null,
    trackingHealth: "Unknown",
    shippingLoss: false, highFee: false, highAffiliate: false,
  };
}
async function customerDetail(scope: ProductionScope, customerId: string) {
  return get(`/api/customers/${encodeURIComponent(customerId)}?${qs(scope)}`).then(body => assertExplorerReadBody(body, explorerClientReadScope(scope)));
}
function event(row: any, order: OrderSummary, sourceOrder: any, credits: any[] = []): OrderTimelineEvent {
  const tech = row?.technical_evidence || row?.technical || {};
  const id = String(row?.id || crypto.randomUUID());
  const eventType = String(row?.event_type || row?.activity_type || "").toLowerCase();
  const source = String(row?.source_platform || tech?.source_platform || "").toLowerCase();
  const matchingCredits = credits.filter((credit:any) => String(credit?.touchpoint_event_id || "") === id || String(credit?.conversion_event_id || "") === id);
  const attributed = matchingCredits.find((credit:any) => credit?.status === "attributed") || null;
  const affiliateId = row?.affiliate_id || attributed?.affiliate_id;
  const offerId = row?.offer_id || attributed?.offer_id;
  const explicitOrder = Boolean(exactRelatedOrder(row, [sourceOrder]));
  const baseLabel = String(row?.title || row?.event_type || row?.activity_type || "Evidence").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());
  const label = eventType === "click" && source === "everflow" ? "Everflow Affiliate Click" : baseLabel;
  const sourceLabel = source ? (source === "commas" ? "Commas" : source === "everflow" ? "Everflow" : source) : "";
  const context = [sourceLabel || null, explicitOrder ? `Order ${order.number}` : null].filter(Boolean).join(" · ");
  const attributionContext = affiliateId || offerId
    ? `${attributed ? "Journey attributed · " : "Reported identifiers · "}${affiliateId ? `Affiliate ${affiliateId}` : ""}${affiliateId && offerId ? " · " : ""}${offerId ? `Offer ${offerId}` : ""}`
    : "";
  const identifiers = [
    row?.transaction_id ? { id: `${id}:transaction`, type: "Transaction ID", value: String(row.transaction_id), eventId: id } : null,
    row?.affiliate_id ? { id: `${id}:affiliate`, type: "Affiliate ID", value: String(row.affiliate_id), eventId: id } : null,
    row?.offer_id ? { id: `${id}:offer`, type: "Offer ID", value: String(row.offer_id), eventId: id } : null,
  ].filter(Boolean) as any[];
  return {
    id, label, timestamp: when(row?.event_time || row?.occurred_at), context, attributionContext,
    status: /refund|chargeback/i.test(label) ? "Negative" : "Observed",
    confidence: row?.system_derived ? "Derived from retained evidence" : "Observed evidence",
    originalUrl: String(row?.url || row?.display_fields?.url || ""), referrer: "", destinationUrl: "",
    queryParameters: {}, identifiers, redirects: [], diagnostics: [],
    evidence: Object.entries(tech).filter(([,v])=>v !== null && v !== undefined && typeof v !== "object").slice(0,8).map(([k,v])=>`${k}: ${String(v)}`),
    relationships: explicitOrder ? [{ type: "Order", id: order.id, label: order.number }] : [],
  };
}

export class ProductionOrderRepository {
  async listOrders(scope: ProductionScope, filter: OrderListFilter = {}): Promise<OrderSummary[]> {
    if (!scope.authenticated) return [];
    if (!scope.workspaceId) throw new Error("Order workspace is unavailable.");
    let offset: number | null = 0;
    let rows: OrderSummary[] = [];
    const seen = new Set<string>();
    while (offset !== null) {
      const page = await get(`/api/customer-orders?${qs(scope,{limit:100,offset,person_id:filter.customerId})}`);
      assertExplorerReadBody(page, explorerClientReadScope(scope));
      if (!Array.isArray(page.orders)) throw new Error("Order list is unavailable.");
      for (const entry of page.orders) {
        const value = summary(entry.order,entry.customer,scope);
        if (!seen.has(value.id)) { seen.add(value.id); rows.push(value); }
      }
      if (page.next_offset !== null && (!Number.isInteger(page.next_offset) || page.next_offset <= offset)) throw new Error("Order pagination is unavailable.");
      offset = page.next_offset;
    }
    if (filter.query) {
      const q=filter.query.trim().toLowerCase();
      const names = new Map<string,string>();
      // Name search uses the existing permission-projected Customer API. The
      // stable Orders API remains compatible with older serving UIs.
      if (q.length >= 3 && !/^\d+$/.test(q)) {
        let cursor: string | null = null; const cursors = new Set<string>();
        do {
          const page = await get(`/api/customers?${qs(scope,{search:filter.query,limit:50,cursor})}`);
          assertExplorerReadBody(page,explorerClientReadScope(scope));
          if (!Array.isArray(page.customers)) throw Error("Customer search unavailable");
          for (const item of page.customers) if (item.customer?.id) names.set(item.customer.id,String(item.customer.display_name || "Linked customer"));
          if (!page.has_more) break;
          if (!page.next_cursor || cursors.has(page.next_cursor)) throw Error("Customer search pagination unavailable");
          cursor=page.next_cursor; cursors.add(cursor!);
        } while(cursor);
      }
      rows=rows.map(r=>names.has(r.customerId)?{...r,customerName:names.get(r.customerId)!}:r)
        .filter(r=>`${r.number} ${r.customerName}`.toLowerCase().includes(q) || names.has(r.customerId));
    }
    if (filter.offerId) rows = rows.filter((r:OrderSummary)=>r.offerId === filter.offerId || Boolean(filter.customerId && !r.offerId));
    return rows;
  }
  async resolveOrder(scope: ProductionScope, id: string) {
    const rows = await this.listOrders(scope,{});
    const r = rows.find(x=>x.id===id || x.number===id);
    return r ? { organizationId:r.organizationId, businessContextId:scope.readMode === "legacy_organization" ? null : r.offerId || scope.businessContextId || "", orderId:r.id } : null;
  }
  async loadWorkspace(scope: ProductionScope, id: string): Promise<OrderWorkspaceSnapshot|null> {
    const result = await get(`/api/customer-orders?${qs(scope,{order_id:id,limit:1})}`);
    assertExplorerReadBody(result, explorerClientReadScope(scope));
    const entry = result.orders?.[0];
    let raw:any=entry?.order;
    let detail:any=raw ? {customer:entry.customer,orders:[raw],journeys:[]} : null;
    if (entry?.customer?.id) {
      try { detail=await customerDetail(scope,entry.customer.id); }
      catch { detail={customer:entry.customer,orders:[raw],journeys:[],enrichment:{customer:{state:"unavailable"}}}; }
    }
    if(!detail||!raw) return null;
    const compact = (Array.isArray(detail.orders) ? detail.orders : []).find((r: any) => String(r.platform_order_id || r.order_id) === String(raw.platform_order_id || raw.order_id));
    // Older Core summaries may use customer history as a compatibility fallback.
    // An exact-order commerce projection is authoritative even when empty.
    if (!Array.isArray(raw.products) && compact) raw = { ...raw, ...compact };
    const o=summary(raw,detail.customer,scope);
    let enrichmentUnavailable = Object.values(detail.enrichment || {}).some((value: any) => value.state === "unavailable");
    const journeys=Array.isArray(detail.journeys)?detail.journeys:[];
    let jd:any=null;
    if(journeys[0]?.id) {
      try { jd=await readJourneyPages((cursor) => get(`/api/customers/${encodeURIComponent(o.customerId)}/journeys/${encodeURIComponent(journeys[0].id)}?${qs(scope,{limit:100,cursor})}`)); }
      catch { enrichmentUnavailable=true; }
    }
    const rows=Array.isArray(jd?.events)?jd.events:Array.isArray(jd?.activity)?jd.activity:[];
    const purchaseIds = new Set(rows.filter((r:any) => exactRelatedOrder(r,[raw])).map((r:any) => String(r.id)));
    const credits=(Array.isArray(jd?.attribution)?jd.attribution:[]).filter((c:any) => purchaseIds.has(String(c.conversion_event_id)));
    const timeline: OrderTimelineEvent[] = rows.map((r:any)=>event(r,o,raw,credits));
    const credit=credits.find((c:any)=>c?.status==="attributed")||{};
    const affiliate=credit?.affiliate_id ? `Affiliate ${credit.affiliate_id}` : "Not observed";
    const offer=credit?.offer_id ? `Offer ${credit.offer_id}` : "Not observed";
    const trafficSource=String(credit?.source || credit?.medium || "").trim() || "Not observed";
    const attributedCredits = credits.filter((c:any)=>c?.status==="attributed");
    o.trackingHealth = attributedCredits.length && timeline.length ? "Healthy" : timeline.length ? "Incomplete" : "Unknown";
    const clickRow = rows.find((r:any)=>String(r?.event_type || r?.activity_type || "").toLowerCase()==="click");
    const explicitPurchaseRow = rows.find((r:any) =>
      String(r?.event_type || r?.activity_type || "").toLowerCase() === "purchase"
      && exactRelatedOrder(r, [raw]));
    const clickTs=Date.parse(String(clickRow?.event_time || clickRow?.occurred_at || ""));
    const purchaseTs=Date.parse(String(explicitPurchaseRow?.event_time || explicitPurchaseRow?.occurred_at || ""));
    const deltaMs=Number.isFinite(clickTs)&&Number.isFinite(purchaseTs)&&purchaseTs>=clickTs ? purchaseTs-clickTs : null;
    const clickPurchaseDelta=deltaMs===null ? "Not calculated" : `${Math.floor(deltaMs/60000)}m ${Math.floor((deltaMs%60000)/1000)}s`;
    return {
      order:o,
      commerceRecords:[commerceRecord(raw)],
      commercial:{mainProduct:"Not available from current Order read model",orderBumps:[],upsells:[],shippingCharged:0,taxCollected:0,discounts:0,quantity:0},
      ledger:[],
      shipping:{charged:0,actual:0,packaging:0,margin:0},
      processorFee:{processor:"Not available",pricingRule:"Not available",percentageRate:0,fixedFee:0,currency:"USD",captures:[],expectedFee:0,observedFee:0,variance:0,settlementStatus:"Not available"},
      attribution:{trafficSource,affiliate,campaign:String(credit?.campaign_id || "Not observed"),creative:"Not observed",offerUrl:offer,landingPage:"Not observed",clickPurchaseDelta},
      timeline, identifiers:timeline.flatMap(x=>x.identifiers),
      relatedCustomer:{id:o.customerId,name:o.customerName},
      relatedOffer:{id:String(credit?.offer_id||""),name:offer},
      trackingExplanation: enrichmentUnavailable ? "Journey, attribution or commission evidence is unavailable. The retained order and customer records remain accessible." : timeline.length ? "Retained production Journey evidence is available." : "No canonical Journey evidence was returned for this Order.",
      waitingOn:[], intelligence:[],
    };
  }
  async loadTimeline(scope: ProductionScope,id:string){return (await this.loadWorkspace(scope,id))?.timeline||[];}
  async loadDrawer(scope: ProductionScope,id:string,drawerId:string):Promise<OrderDrawerRecord|null>{
    const w=await this.loadWorkspace(scope,id); if(!w)return null;
    const separator = drawerId.indexOf(":");
    const kind = separator < 0 ? drawerId : drawerId.slice(0, separator);
    const key = separator < 0 ? "" : drawerId.slice(separator + 1);
    if(kind==="event"||kind==="timeline-event"){
      const e=w.timeline.find(x=>x.id===key); if(!e)return null;
      return {id:drawerId,mode:"journey",title:e.label,question:"What happened, and what retained production evidence supports it?",summary:`${e.status} · ${e.confidence}`,status:e.status,facts:[{label:"Timestamp",value:e.timestamp},{label:"Evidence state",value:e.status}],originalUrl:e.originalUrl,identifiers:e.identifiers,diagnostics:e.diagnostics,evidence:e.evidence.length?e.evidence:["Retained Journey event"],relationships:e.relationships};
    }
    return null;
  }
  async search(scope: ProductionScope,query:string):Promise<OrderSearchResult[]>{
    const rows=await this.listOrders(scope,{query}); return rows.slice(0,12).map(r=>({id:`order:${r.id}`,type:"Order",title:r.number,subtitle:r.customerName,value:r.id,href:withDevelopmentIdentity(withExplorerReadMode(orderDeepLinkHref({orderId:r.id,customerId:r.customerId}),scope.readMode),scope.session.identity.id)}));
  }
  async resolveDeepLink(scope: ProductionScope,state:OrderDeepLinkState){
    const list=await this.listOrders(scope,{offerId:state.offerId,customerId:state.customerId});
    const snap=state.orderId?await this.loadWorkspace(scope,state.orderId):null;
    return normalizeOrderDeepLink(state,list,snap);
  }
}
export const productionOrderRepository = new ProductionOrderRepository();
