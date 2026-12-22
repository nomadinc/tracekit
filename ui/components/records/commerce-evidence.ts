import * as React from "react";
import type { CommerceRecord } from "@/lib/reporting/commerce-record";
import { commerceTimestamp } from "@/lib/reporting/commerce-record";
import { formatObservedMoney } from "@/lib/reporting/observed-money";
const h = React.createElement;
export function CommerceEvidence({ records, title = "Commerce activity" }: { records: CommerceRecord[]; title?: string }) {
  return h("section", { className: "m-5 min-w-0 rounded-xl border border-white/10", "aria-label": title },
    h("header", { className: "border-b border-white/10 p-4" }, h("h2", { className: "font-semibold" }, title),
      h("p", { className: "mt-1 text-xs text-slate-400" }, "Retained order observations. Purchase activity is separate from acquisition Journey attribution, qualified fees and profit.")),
    !records.length ? h("p", { className: "p-4 text-sm text-slate-400" }, "No authorized commerce details returned.") :
    records.map(record => h("article", { key: record.id, className: "min-w-0 space-y-4 border-b border-white/10 p-4 last:border-0" },
      h("div", null, h("h3", { className: "break-words font-medium" }, `Order ${record.number}`),
        h("p", { className: "text-xs text-slate-400" }, [record.source || "Source unavailable", record.status || "Status unavailable", commerceTimestamp(record.timestamp)].join(" · "))),
      h("dl", { className: "grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4" },
        ...[["Observed order value", record.amount], ["Shipping charged", record.shipping], ["Tax", record.tax], ["Discount", record.discount]].map(([label, value]) => h("div", { key: String(label) }, h("dt", { className: "text-xs text-slate-400" }, label), h("dd", null, formatObservedMoney(value, record.currency))))),
      h("div", null, h("h4", { className: "text-sm font-medium" }, "Products"),
        !record.products.length ? h("p", { className: "text-xs text-slate-400" }, "Product evidence unavailable.") : h("ul", { className: "mt-2 space-y-2" }, record.products.map((product, index) => h("li", { key: index, className: "break-words rounded-lg bg-white/[.035] p-3 text-sm" },
          h("strong", { className: "font-medium" }, product.name || "Product name unavailable"),
          h("p", { className: "mt-1 text-xs text-slate-400" }, [product.sku ? `SKU ${product.sku}` : null, product.quantity === null ? "Quantity unavailable" : `Quantity ${product.quantity}`, product.price_incl_tax !== null ? `Retained price incl. tax ${formatObservedMoney(product.price_incl_tax, product.currency)}` : product.unit_price != null ? `Retained unit price ${formatObservedMoney(product.unit_price, product.currency)}` : null].filter(Boolean).join(" · "))))),
        record.productsHasMore ? h("p", { className: "text-xs text-slate-400" }, "Additional product observations are not included in this bounded read.") : null),
      h("div", null, h("h4", { className: "text-sm font-medium" }, "Order-reported marketing fields"),
        h("p", { className: "text-xs text-slate-400" }, "These fields do not establish acquisition attribution or an Offer relationship."),
        Object.keys(record.reported).length ? h("dl", { className: "mt-2 grid gap-2 text-sm sm:grid-cols-2" }, Object.entries(record.reported).map(([key, value]) => h("div", { key }, h("dt", { className: "capitalize text-slate-400" }, key), h("dd", { className: "break-words" }, value)))) : h("p", { className: "text-xs text-slate-400" }, "No authorized order-reported marketing fields returned.")),
      h("div", null, h("h4", { className: "text-sm font-medium" }, "Commerce and payment activity"),
        h("ol", { className: "mt-2 space-y-2 text-sm" },
          h("li", null, `Order placed · ${commerceTimestamp(record.timestamp)}`),
          ...record.payments.map((p, i) => h("li", { key: i }, [p.kind, p.type, p.status, commerceTimestamp(p.timestamp), formatObservedMoney(p.amount, p.currency)].filter(Boolean).join(" · ")))),
        h("p", { className: "mt-2 text-xs text-slate-400" }, record.payments.length ? "Provider-reported payment/refund observations; not certified settlement, fees or profit. Missing amounts remain unavailable." : "Payment and refund evidence unavailable from this read. No zero balance or absence of refunds is inferred."),
        record.paymentsHasMore ? h("p", { className: "text-xs text-slate-400" }, "Additional payment/refund observations are not included in this bounded read.") : null))));
}
