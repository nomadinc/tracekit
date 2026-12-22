import { observedAmount } from "./observed-money";
export type CommerceRecord = {
  id: string; number: string; timestamp: string | null; source: string | null; status: string | null;
  currency: string | null; amount: string | number | null;
  products: Array<{ name: string | null; sku: string | null; quantity: number | null; price_incl_tax: string | null; unit_price?: string | null; currency: string | null }>;
  productsHasMore: boolean; shipping: string | null; tax: string | null; discount: string | null;
  reported: { affiliate?: string; offer?: string; source?: string; medium?: string; campaign?: string; creative?: string };
  payments: Array<{ kind: string; type: string | null; status: string | null; timestamp: string | null; amount: string | null; currency: string | null }>;
  paymentsHasMore: boolean;
};
const text = (v: unknown) => typeof v === "string" && v.trim() ? v.trim() : null;
const money = (v: unknown) => observedAmount(v) === null ? null : String(v);
export function commerceRecord(row: any): CommerceRecord {
  const r = row.reported_attribution || {};
  return {
    id: String(row.platform_order_id || row.order_id || ""), number: String(row.order_id || row.platform_order_id || "Order"),
    timestamp: text(row.order_ts || row.created_at), source: text(row.platform), status: text(row.status_norm || row.status),
    currency: text(row.currency), amount: money(row.amount ?? row.gross_amount),
    products: (Array.isArray(row.products) ? row.products : []).map((p: any) => ({ name: text(p.name), sku: text(p.sku), quantity: Number.isSafeInteger(p.quantity) ? p.quantity : null, price_incl_tax: money(p.price_incl_tax), unit_price: money(p.unit_price), currency: text(p.currency || row.currency) })),
    productsHasMore: row.products_has_more === true,
    shipping: money(row.shipping_amount), tax: money(row.tax_amount), discount: money(row.discount_amount),
    reported: Object.fromEntries(["affiliate", "offer", "source", "medium", "campaign", "creative"].filter(k => text(r[k])).map(k => [k, text(r[k])!])),
    payments: [...(Array.isArray(row.payment_observations) ? row.payment_observations : []), ...(Array.isArray(row.refund_observations) ? row.refund_observations : [])].map((p: any) => ({ kind: String(p.kind || "Provider observation"), type: text(p.type), status: text(p.status), timestamp: text(p.occurred_at), amount: money(p.amount), currency: text(p.currency) })),
    paymentsHasMore: row.payment_observations_has_more === true || row.refund_observations_has_more === true,
  };
}
export function commerceTimestamp(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Timestamp unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" }).format(new Date(value));
}
