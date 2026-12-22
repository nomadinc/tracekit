/** Bounded provider observations, never a profit/settlement or attribution conclusion.
 * Only call after the existing tenant/context publication read boundary. Never
 * serialize provider payloads, payment details, addresses or cost assertions. */
const text = (v: unknown) => typeof v === "string" && v.trim() ? v.trim().slice(0, 240) : null;
const money = (v: unknown) => {
  if (v === null || v === undefined || (typeof v !== "string" && typeof v !== "number")) return null;
  const s = String(v); return /^-?\d+(?:\.\d+)?$/.test(s) && s.length <= 60 ? s : null;
};
const quantity = (v: unknown) => Number.isSafeInteger(Number(v)) && v !== null && v !== "" && Number(v) >= 0 ? Number(v) : null;
function rows(value: any): any[] { return Array.isArray(value) ? value : Array.isArray(value?.nodes) ? value.nodes : []; }
export function projectOrderCommerce(order: any) {
  const raw = order.raw_json && typeof order.raw_json === "object" ? order.raw_json : {};
  const items = [raw.lines, raw.line_items, raw.items, raw.products, raw.lineItems?.nodes].find(Array.isArray) || [];
  const currency = /^[A-Z]{3}$/.test(String(order.currency)) ? order.currency : null;
  const products = items.slice(0, 100).map((item: any) => ({
    name: text(item?.product_title || item?.name || item?.title || item?.product_name || item?.productName),
    sku: text(item?.sku || item?.SKU || item?.product_sku || item?.productSku || item?.variant?.sku),
    quantity: quantity(item?.quantity ?? item?.qty),
    price_incl_tax: money(item?.price_incl_tax),
    price_excl_tax: money(item?.price_excl_tax),
    unit_price: money(item?.originalUnitPriceSet?.shopMoney?.amount ?? item?.price),
    currency: /^[A-Z]{3}$/.test(String(item?.currency || item?.originalUnitPriceSet?.shopMoney?.currencyCode)) ? (item.currency || item.originalUnitPriceSet.shopMoney.currencyCode) : item?.currency ? null : currency,
  }));
  const a = raw.attribution && typeof raw.attribution === "object" ? raw.attribution : {};
  const financialEvents = (values: any[], kind: string) => values.slice(0, 100).map((v: any) => ({
    kind, type: text(v?.type || v?.kind), status: text(v?.status),
    occurred_at: text(v?.date_created || v?.created_at || v?.createdAt), amount: money(v?.amountSet?.shopMoney?.amount ?? v?.amount),
    currency: /^[A-Z]{3}$/.test(String(v?.currency || v?.amountSet?.shopMoney?.currencyCode)) ? (v.currency || v.amountSet.shopMoney.currencyCode) : null,
    provenance: "Provider-reported order observation; not a qualified ledger or settlement conclusion",
  }));
  return {
    products, products_has_more: items.length > products.length,
    shipping_amount: money(order.shipping_amount), tax_amount: money(order.tax_amount),
    product_subtotal: money(order.product_subtotal), discount_amount: money(raw.total_discount ?? raw.total_discounts ?? raw.totalDiscountsSet?.shopMoney?.amount),
    reported_attribution: {
      affiliate: text(order.affiliate_id) || text(a.affiliate), offer: text(order.everflow_offer_id),
      source: text(a.utm_source || order.source_id), medium: text(a.utm_medium),
      campaign: text(a.utm_campaign), creative: text(a.utm_content),
      provenance: "Reported on the order; acquisition Journey attribution is separate",
    },
    payment_observations: financialEvents(rows(raw.transactions), "payment"),
    refund_observations: financialEvents(rows(raw.refunds), "refund"),
    payment_observations_has_more: rows(raw.transactions).length > 100,
    refund_observations_has_more: rows(raw.refunds).length > 100,
    payment_status: text(raw.payment_status), fulfillment_status: text(raw.fulfillment_status),
  };
}
