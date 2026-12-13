import { financialContextOrderRelation } from "../commerce/context-publication-reader";
import { adminSupportReadKey } from "../identity/admin-support-read";
import { requireResourceScope } from '../identity/authorization-gateway';
import { authorizedMissionControlContext, requireMissionControlFinancialAccess } from '../mission-control/persistent-context';
import type { TraceKitSessionContext } from '../identity/persistent-types';
import { projectOrderCosts, summarizeOrderCosts } from '../../../shared/product-cost-profitability';
import type { Scope, Order, Line, Product, CostRule } from '../../../shared/product-cost-profitability';

type Row = Record<string, any>;
export type ProfitabilityRead = { status: 'available' | 'unavailable'; reason?: string; scope?: Scope;
  orders: ReturnType<typeof projectOrderCosts>[]; currencies: ReturnType<typeof summarizeOrderCosts>; coverage: 'observed_records_only' };
export type ProfitabilityPersistence = { request: (path: string, init?: RequestInit) => Promise<Row[]>; count: (path: string) => Promise<number> };
const unavailable = (reason: string): ProfitabilityRead => ({ status:'unavailable', reason, orders:[], currencies:[], coverage:'observed_records_only' });
function numericText(value: unknown): string | null { return typeof value === 'string' ? value : null; }
function integerText(value: unknown): string { return typeof value === 'string' ? value : Number.isSafeInteger(value) ? String(value) : ''; }
function platform(value: unknown): string { return value === '29next' ? 'next29' : String(value || ''); }
/** Read-only, bounded projection using the installed org-owned rule foundation.
 * No campaign discovery, legacy cost apply, financial-ledger write, or rollup mutation.
 */
export async function readOrderProfitability(session: TraceKitSessionContext, from: string, to: string, persistence: ProfitabilityPersistence): Promise<ProfitabilityRead> {
  const support = adminSupportReadKey(session) !== null;
  const context = authorizedMissionControlContext(session);
  if (!context || (!support && session.membership.organizationId !== context.organization.id) || context.organization.accountId !== session.activeAccount.id) return unavailable('scope_unavailable');
  if (support && !requireMissionControlFinancialAccess(session, 'business_context').full) return unavailable('scope_unavailable');
  requireResourceScope(session, context.organization.id, 'financials.view');
  requireResourceScope(session, context.organization.id, 'orders.view_financials');
  requireResourceScope(session, context.organization.id, 'orders.view');
  requireResourceScope(session, context.organization.id, 'product_costs.view');
  if (!Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(from) >= Date.parse(to)) return unavailable('invalid_window');
  const scope: Scope = { organizationId:context.organization.id, businessContextId:context.context.id, from, to };
  const org = `organization_id=eq.${encodeURIComponent(scope.organizationId)}`;
  // Existing SQL read RPC independently revalidates the actor/membership before rule access.
  // It is a read operation; it does not insert an audit row or alter rules.
  if (support && session.permissionOverrides.some(override =>
    override.capability === 'product_costs.view' &&
    (override.organizationId == null || override.organizationId === scope.organizationId) &&
    (override.effect === 'deny' || override.resourceType != null || override.resourceId != null))) return unavailable('cost_authority_unavailable');
  // Client rule reads retain the independent membership RPC. Support reads use
  // the verified platform scope and the same bounded organization rule query below.
  const catalog = support ? null : await persistence.request('rpc/tracekit_product_costs_v1', { method:'POST',body:JSON.stringify({p_operation:'read',p_actor:session.user.id,p_identity:session.externalWorkosUserId,p_membership:session.membership.id,p_organization:scope.organizationId,p_rows:[],p_correlation:session.correlationId}) });
  if(catalog && (catalog.length !== 1 || catalog[0].ok !== true || catalog[0].organizationId !== scope.organizationId || !Array.isArray(catalog[0].rules))) return unavailable('cost_authority_unavailable');
  const orderRelation = await financialContextOrderRelation(persistence, scope.organizationId, scope.businessContextId);
  const queries = {
    orders:`${orderRelation}?${org}&business_context_id=eq.${encodeURIComponent(scope.businessContextId)}&order_ts=gte.${encodeURIComponent(from)}&order_ts=lt.${encodeURIComponent(to)}&select=canonical_order_id,organization_id,business_context_id,connection_id,provider_account_id,platform,order_ts,gross_amount::text,currency,evidence_id,provider_order_id,raw_json&order=canonical_order_id.asc`,
    lines:`commerce_order_lines?${org}&select=id,organization_id,canonical_order_id,connection_id,provider_account_id,provider_product_id,evidence_id,source_line_key,quantity::text,currency&order=id.asc`,
    products:`commerce_provider_products?${org}&select=id,organization_id,connection_id,provider_account_id,title,evidence_id,metadata&order=id.asc`,
    rules:`tracekit_product_cost_rules?${org}&select=id::text,organization_id,platform,sku,product_name,package_quantity::text,package_cost::text,shipping_cost::text,shipping_basis,currency,is_active,allow_unit_fallback&order=id.asc`,
  };
  // Refuse an incomplete PostgREST page rather than certifying the first 1000 rows.
  // Bounded read-time result is not an MVCC snapshot or a period-coverage certification.
  async function bounded(path: string) {
    const rows = await persistence.request(path+'&limit=501');
    const count = await persistence.count(path);
    if (rows.length > 500 || count !== rows.length || !Number.isSafeInteger(count)) throw new Error('Incomplete projection read');
    return rows;
  }
  const [orders, lines, products, rules] = await Promise.all(Object.values(queries).map(bounded));
  // Reject drift between the independently authorized catalog and exact-text rule read.
  if (catalog) {
    const authorizedIds = catalog[0].rules.map((r: Row)=>String(r.id)).sort();
    if(JSON.stringify(authorizedIds)!==JSON.stringify(rules.map(r=>String(r.id)).sort())) return unavailable('cost_rules_changed');
  }
  if([...orders,...lines,...products,...rules].some(r=>r.organization_id!==scope.organizationId)) return unavailable('foreign_projection');
  const productRows: Product[] = products.map(p=>({id:p.id,organizationId:p.organization_id,connectionId:p.connection_id,providerAccountId:p.provider_account_id,
    platform:platform(p.metadata?.provider),sku:typeof p.metadata?.sku==='string'?p.metadata.sku:null,name:p.title,
    // Only absent/null package evidence permits the accepted owner-rule fallback.
    // Explicit malformed values remain an invalid string marker for shared validation.
    unitsPerItem:p.metadata?.package_quantity == null ? null : integerText(p.metadata.package_quantity),evidenceId:p.evidence_id}));
  const ruleRows: CostRule[] = rules.map(r=>({id:r.id,organizationId:r.organization_id,platform:platform(r.platform),sku:r.sku,productName:r.product_name,
    packageQuantity:integerText(r.package_quantity),packageCost:numericText(r.package_cost),shippingCost:numericText(r.shipping_cost),currency:r.currency,active:r.is_active===true,allowUnitFallback:r.allow_unit_fallback===true,shippingBasis:r.shipping_basis==='per_order'?('per_order' as const):null}));
  const lineRows: Line[] = lines.map(l=>({id:l.id,orderId:l.canonical_order_id,organizationId:l.organization_id,connectionId:l.connection_id,providerAccountId:l.provider_account_id,productId:l.provider_product_id,quantity:integerText(l.quantity),evidenceId:l.evidence_id,currency:l.currency}));
  const seen = new Set<string>();
  const projected = orders.map(o=>{
    if(!o.canonical_order_id || seen.has(o.canonical_order_id)) throw new Error('Ambiguous canonical order');
    seen.add(o.canonical_order_id);
    const order: Order={id:o.canonical_order_id,organizationId:o.organization_id,businessContextId:o.business_context_id,connectionId:o.connection_id,providerAccountId:o.provider_account_id,platform:platform(o.platform),occurredAt:o.order_ts,gross:numericText(o.gross_amount),currency:o.currency};
    const retained = lines.filter(l=>l.canonical_order_id===order.id);
    return projectOrderCosts(scope,order,lineRows.filter(l=>l.orderId===order.id),productRows,ruleRows,retainedLineCoverage(o,retained));
  });
  return {status:'available',scope,orders:projected,currencies:summarizeOrderCosts(projected),coverage:'observed_records_only'};
}

/** Compare exact retained source line identities/quantities, not inflated historical gross amounts. */
export function retainedLineCoverage(order: Row, lines: Row[]): boolean {
  const raw = order.raw_json;
  // Shopify retains GraphQL lineItems; legacy export envelopes retain line_items.
  // Explicit malformed current evidence cannot fall back to a legacy list.
  const graph = raw?.lineItems;
  const sourceLines = order.platform === 'shopify'
    ? Object.prototype.hasOwnProperty.call(raw || {}, 'lineItems')
      ? (Array.isArray(graph?.nodes) ? graph.nodes : Array.isArray(graph?.edges) && graph.edges.every((e: Row) => e?.node) ? graph.edges.map((e: Row) => e.node) : null)
      : raw?.line_items
    : raw?.lines;
  // Next29's authoritative Order identity is `number` (Next29OrderSummary),
  // not a fabricated `id`. Preserve the accepted legacy id-only envelope.
  // An explicitly malformed/contradictory number must never fall back to id.
  const sourceId = raw && order.platform === 'next29' && Object.prototype.hasOwnProperty.call(raw,'number') ? raw.number : raw?.id;
  if (!order.evidence_id || !order.provider_order_id || !raw ||
    !(typeof sourceId==='string'&&sourceId.length>0 || typeof sourceId==='number'&&Number.isSafeInteger(sourceId)) ||
    String(sourceId) !== String(order.provider_order_id) || !Array.isArray(sourceLines) || sourceLines.length === 0 || sourceLines.length !== lines.length) return false;
  const seen = new Set<string>();
  return sourceLines.every((source: Row) => {
    if(!source || !['string','number'].includes(typeof source.id) || (typeof source.id==='number'&&!Number.isSafeInteger(source.id))) return false;
    const key=String(source.id); if(seen.has(key)) return false; seen.add(key);
    const matching=lines.filter(l=>l.source_line_key===key&&l.evidence_id===order.evidence_id);
    if(matching.length!==1) return false;
    if(order.platform==='shopify'){
      const metadata=matching[0].metadata;
      const productId=source.product?.id??source.variant?.product?.id;
      const sku=source.sku??source.variant?.sku;
      if(!metadata||typeof productId!=='string'||typeof source.variant?.id!=='string'||typeof sku!=='string'||!sku||metadata.provider_product_id!==productId||metadata.provider_variant_id!==source.variant.id||metadata.sku!==sku)return false;
    }
    const a=integerText(source.quantity), b=integerText(matching[0].quantity);
    if(!/^[1-9]\d{0,8}(?:\.0+)?$/.test(a)||!/^[1-9]\d{0,8}(?:\.0+)?$/.test(b)) return false;
    return BigInt(a.split('.')[0])===BigInt(b.split('.')[0]);
  });
}

export type ProfitabilitySummary = Omit<ProfitabilityRead, 'orders'>;
export async function readMissionControlProfitability(session: TraceKitSessionContext, from: string, to: string, persistence: ProfitabilityPersistence): Promise<ProfitabilitySummary> {
  const { full } = requireMissionControlFinancialAccess(session, 'business_context');
  const result = full && session.effectivePermissions.includes('product_costs.view')
    ? await readOrderProfitability(session, from, to, persistence)
    : unavailable('aggregate_disclosure_unverified');
  const { orders: _orders, ...summary } = result;
  return summary;
}
