/** Read-time cost projection. Does not write financial events or certified rollups. */
export type Scope = { organizationId: string; from: string; to: string } & (
  { businessContextId: string; mode?: 'business_context' } |
  { businessContextId: null; mode: 'authorized_organization_portfolio' });
export type CostRule = { id: string; organizationId: string; platform: string; sku: string | null; productName: string | null;
  packageQuantity: string; packageCost: string | null; shippingCost: string | null; currency: string; active: boolean; allowUnitFallback: boolean; shippingBasis?: 'per_package' | 'per_order' | null };
export type Product = { id: string; organizationId: string; connectionId: string; providerAccountId: string; platform: string;
  sku: string | null; name: string; unitsPerItem: string | null; evidenceId: string };
export type Order = { id: string; organizationId: string; businessContextId: string | null; connectionId: string;
  providerAccountId: string; platform: string; occurredAt: string; gross: string | null; currency: string | null };
export type Line = { id: string; orderId: string; organizationId: string; connectionId: string; providerAccountId: string;
  productId: string | null; quantity: string; evidenceId: string; currency: string | null };
export type Money = { amount: string | null; state: 'available' | 'unavailable'; reasons: string[] };
export type OrderProfitability = { orderId: string; currency: string | null; cogs: Money; shipping: Money; grossContribution: Money;
  netProfit: Money; ruleIds: string[]; basis: 'configured_costs_current_at_read'; qualification: string };
const missing = (...reasons: string[]): Money => ({ amount: null, state: 'unavailable', reasons: Array.from(new Set(reasons)) });
const available = (amount: string): Money => ({ amount, state: 'available', reasons: [] });
const sumMoney = (values: string[]): Money => { const total = addAmounts(values); return total === null ? missing('unsupported_decimal_range') : available(total); };
// Exact decimal arithmetic. No binary Number decoding of monetary values.
function decimal(value: string | null): { n: bigint; scale: number } | null {
  if (typeof value !== 'string' || !/^-?\d{1,24}(?:\.\d{1,18})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return { n: BigInt(whole + fraction), scale: fraction.length };
}
function text(n: bigint, scale: number): string {
  const negative = n < BigInt(0); const digits = (negative ? -n : n).toString().padStart(scale + 1, '0');
  const result = scale ? (digits.slice(0, -scale) + '.' + digits.slice(-scale)).replace(/\.?0+$/, '') : digits;
  return (negative && n !== BigInt(0) ? '-' : '') + result;
}
export function addAmounts(values: string[]): string | null {
  const parsed = values.map(decimal); if (parsed.some(v => !v)) return null;
  const scale = Math.max(0, ...parsed.map(v => v!.scale));
  return text(parsed.reduce((n, v) => n + v!.n * BigInt('1' + '0'.repeat(scale - v!.scale)), BigInt(0)), scale);
}
function scaleAmount(amount: string | null, multiplier: bigint): string | null {
  const value = decimal(amount); return value && value.n >= BigInt(0) ? text(value.n * multiplier, value.scale) : null;
}
function positiveInteger(value: string | null): bigint | null {
  return typeof value === 'string' && /^[1-9]\d{0,8}(?:\.0+)?$/.test(value) ? BigInt(value.split('.')[0]) : null;
}
function platform(value: string) { return value === '29next' ? 'next29' : value; }
function productMatchesRule(p: Product, r: CostRule): boolean {
  // All supplied identifiers must agree. Never OR together contradictory SKU/name claims.
  return platform(p.platform) === platform(r.platform) && !!(r.sku || r.productName) &&
    (!r.sku || r.sku === p.sku) && (!r.productName || r.productName === p.name);
}
function validOrder(scope: Scope, order: Order) {
  const from = Date.parse(scope.from), to = Date.parse(scope.to), time = Date.parse(order.occurredAt);
  const contextMatches = scope.mode === 'authorized_organization_portfolio'
    ? scope.businessContextId === null : !!scope.businessContextId && order.businessContextId === scope.businessContextId;
  return !!scope.organizationId && contextMatches && order.organizationId === scope.organizationId &&
    !!order.id && !!order.connectionId && !!order.providerAccountId &&
    Number.isFinite(from) && Number.isFinite(to) && from < to && Number.isFinite(time) && time >= from && time < to;
}
export function projectOrderCosts(scope: Scope, order: Order, lines: Line[], products: Product[], rules: CostRule[], linesComplete: boolean): OrderProfitability {
  const result: OrderProfitability = { orderId: order.id, currency: order.currency, cogs: missing('missing_cost'), shipping: missing('missing_shipping_cost'),
    grossContribution: missing('incomplete_inputs'), netProfit: missing('complete_financial_coverage_not_established'), ruleIds: [],
    basis: 'configured_costs_current_at_read', qualification: 'Gross order value less configured COGS and outbound shipping; before tax, refunds, chargebacks, fees, affiliate payouts and ad spend. Not net profit or a historical cost certification.' };
  const deny = (reason: string) => { result.cogs = missing(reason); result.shipping = missing(reason); result.grossContribution = missing(reason); return result; };
  if (!validOrder(scope, order)) return deny('scope_or_window_mismatch');
  if (!['USD','GBP','EUR'].includes(order.currency || '')) return deny('unsupported_currency');
  if (!linesComplete || lines.length === 0) return deny('incomplete_line_coverage');
  let perOrderShipping: ReturnType<typeof decimal> = null;
  const seen = new Set<string>(); const costs: string[] = [], shipping: string[] = []; const costReasons: string[] = [], shippingReasons: string[] = [];
  for (const line of lines) {
    if (!line.id || seen.has(line.id) || line.orderId !== order.id || line.organizationId !== order.organizationId ||
      line.connectionId !== order.connectionId || line.providerAccountId !== order.providerAccountId || !line.evidenceId || line.currency !== order.currency) return deny('line_identity_or_currency_conflict');
    seen.add(line.id);
    const quantity = positiveInteger(line.quantity);
    if (!quantity) return deny('invalid_purchased_quantity');
    const candidates = products.filter(p => p.id === line.productId && p.organizationId === order.organizationId && p.connectionId === order.connectionId && p.providerAccountId === order.providerAccountId && platform(p.platform) === platform(order.platform) && !!p.evidenceId);
    if (candidates.length !== 1) { costReasons.push('unresolved_product'); shippingReasons.push('unresolved_product'); continue; }
    const product = candidates[0];
    const matching = rules.filter(r => r.active && r.organizationId === order.organizationId && productMatchesRule(product, r));
    // A name/SKU matching multiple provider products cannot silently select a rule in a different account.
    const eligible = matching.filter(r => products.filter(p => p.organizationId === order.organizationId && productMatchesRule(p, r)).length === 1);
    if (eligible.length !== 1) { costReasons.push(eligible.length > 1 ? 'ambiguous_cost_rule' : 'missing_or_ambiguous_cost_rule'); shippingReasons.push('missing_or_ambiguous_cost_rule'); continue; }
    const rule = eligible[0]; result.ruleIds.push(rule.id);
    if (!rule.id || rule.currency !== order.currency) { costReasons.push('cost_currency_mismatch'); shippingReasons.push('cost_currency_mismatch'); continue; }
    const packageQuantity = positiveInteger(rule.packageQuantity);
    // A unique org-owned rule explicitly defines the cost package for this exact product.
    // Missing provider package metadata does not invent a physical-unit count: cost the
    // configured package once per purchased item. Explicit contradictory metadata rejects.
    const units = product.unitsPerItem === null ? packageQuantity : positiveInteger(product.unitsPerItem);
    let packages: bigint | null = null;
    if (units && packageQuantity && units === packageQuantity) packages = quantity;
    else if (units && packageQuantity === BigInt(1) && rule.allowUnitFallback) packages = quantity * units;
    if (packages === null) { costReasons.push('package_quantity_unverified'); shippingReasons.push('package_quantity_unverified'); continue; }
    const cost = scaleAmount(rule.packageCost, packages);
    // Configured fulfillment expense is independent of customer shipping revenue.
    // Keep source/ledger amounts out of this configured-cost projection.
    const configuredShipping = decimal(rule.shippingCost);
    if (cost === null) costReasons.push('missing_or_invalid_cost'); else costs.push(cost);
    if (rule.shippingBasis === 'per_order') {
      if (configuredShipping && configuredShipping.n >= BigInt(0)) {
        if (!perOrderShipping ||
            configuredShipping.n * BigInt('1' + '0'.repeat(perOrderShipping.scale)) >
              perOrderShipping.n * BigInt('1' + '0'.repeat(configuredShipping.scale))) {
          perOrderShipping = configuredShipping;
        }
      } else {
        shippingReasons.push('missing_invalid_or_unqualified_shipping_basis');
      }
    } else {
      const freight = configuredShipping?.n === BigInt(0) ? '0' : rule.shippingBasis === 'per_package' ? scaleAmount(rule.shippingCost, packages) : null;
      if (freight === null) shippingReasons.push('missing_invalid_or_unqualified_shipping_basis'); else shipping.push(freight);
    }
  }
  if (perOrderShipping) {
    if (shipping.length > 0) shippingReasons.push('ambiguous_order_shipping_expense');
    else shipping.push(text(perOrderShipping.n, perOrderShipping.scale));
  }
  result.ruleIds = Array.from(new Set(result.ruleIds));
  result.cogs = costReasons.length ? missing(...costReasons) : sumMoney(costs);
  result.shipping = shippingReasons.length ? missing(...shippingReasons) : sumMoney(shipping);
  const gross = decimal(order.gross);
  if (gross && gross.n >= BigInt(0) && result.cogs.amount !== null && result.shipping.amount !== null) {
    const amount = addAmounts([order.gross!, '-'+result.cogs.amount, '-'+result.shipping.amount]);
    if (amount !== null) result.grossContribution = available(amount);
  }
  return result;
}
export function summarizeOrderCosts(rows: OrderProfitability[]) {
  const groups = new Map<string, OrderProfitability[]>();
  for (const row of rows) { const code = row.currency || 'UNKNOWN'; groups.set(code, [...(groups.get(code) || []), row]); }
  return Array.from(groups).map(([currency, entries]) => ({ currency, observedOrders: entries.length,
    cogs: entries.every(r => r.cogs.amount !== null) ? sumMoney(entries.map(r=>r.cogs.amount!)) : missing('incomplete_cost_coverage'),
    shipping: entries.every(r => r.shipping.amount !== null) ? sumMoney(entries.map(r=>r.shipping.amount!)) : missing('incomplete_shipping_coverage'),
    grossContribution: entries.every(r=>r.grossContribution.amount !== null) ? sumMoney(entries.map(r=>r.grossContribution.amount!)) : missing('incomplete_gross_contribution'),
    netProfit: missing('complete_financial_coverage_not_established') }));
}
