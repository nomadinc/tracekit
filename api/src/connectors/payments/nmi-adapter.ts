import { classifyNmiRefund, nmiXmlBlocks, nmiXmlValue, parseNmiRefundEvidence, parseNmiTimestamp } from "../../nmi-refunds.ts";
import type { PaymentObservation, PaymentProviderAdapter, PaymentScope } from "./contracts.ts";
import { validatePaymentCursor } from "./runtime.ts";

const hosts = new Set(["https://secure.networkmerchants.com", "https://secure.nmi.com", "https://sandbox.nmi.com"]);
function credential(secret: string, environment: PaymentScope["environment"]) {
  const parsed = JSON.parse(secret) as { securityKey?: string; baseUrl?: string };
  const baseUrl = parsed.baseUrl || (environment === "live" ? "https://secure.networkmerchants.com" : "https://sandbox.nmi.com");
  if (typeof parsed.securityKey !== "string" || !parsed.securityKey.trim() || parsed.securityKey.length > 4096 || !hosts.has(baseUrl) || (environment === "sandbox") !== (baseUrl === "https://sandbox.nmi.com")) throw new Error("nmi_credential_invalid");
  return { securityKey: parsed.securityKey.trim(), baseUrl };
}
/** Classic Query reads only. Existing certified refund classifier is reused unchanged. */
export function nmiPaymentAdapter(transport: typeof fetch = fetch): PaymentProviderAdapter {
  async function query(secret: string, environment: PaymentScope["environment"], fields: Record<string, string>) {
    const keys = credential(secret, environment);
    const response = await transport(`${keys.baseUrl}/api/query.php`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ security_key: keys.securityKey, ...fields }).toString() });
    if (!response.ok) throw new Error(response.status === 429 ? "nmi_rate_limited" : "nmi_query_failed");
    const xml = await response.text();
    if (xml.length > 4000000 || !/<nm_response[>\s]/.test(xml) || nmiXmlBlocks(xml, "error_response").length) throw new Error("nmi_response_invalid");
    return xml;
  }
  async function accessIdentity(secret: string, environment: PaymentScope["environment"]) {
    const key = credential(secret, environment).securityKey;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`nmi:${environment}:${key}`));
    return `provisional:nmi-key:${Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("")}`;
  }
  return {
    async verify(secret, expected, environment) {
      const profile = await query(secret, environment, { report_type: "profile" });
      const merchants = nmiXmlBlocks(profile, "merchant");
      if (merchants.length !== 1) throw new Error("nmi_profile_access_unavailable");
      const id = nmiXmlValue(merchants[0], "gateway_id");
      if (id && !expected.startsWith("provisional:nmi-key:") && id !== expected) throw new Error("nmi_merchant_identity_mismatch");
      // Check bounded Query read access even for an empty merchant. This is not
      // an import and never asserts that a caller-supplied gateway ID is true.
      const now = new Date(); const from = new Date(now.getTime() - 86400000);
      const stamp = (at: Date) => at.toISOString().replace(/[-:T]/g, "").slice(0, 14);
      await query(secret, environment, { report_type: "transaction", result_limit: "1", page_number: "0", start_date: stamp(from), end_date: stamp(now) });
      const accessId = await accessIdentity(secret, environment);
      if (expected.startsWith("provisional:nmi-key:") && accessId !== expected) throw new Error("nmi_access_binding_mismatch");
      if (id && !expected.startsWith("provisional:nmi-key:")) return { externalAccountId: id, ownershipState: "merchant_verified", identityMethod: "provider_profile",
        capabilities: ["payments", "refunds"], unavailable: ["fees", "chargebacks"] };
      return { externalAccountId: accessId, ownershipState: "credential_scoped", identityMethod: "merchant_query_access",
        ...(expected.startsWith("provisional:nmi-key:") ? {} : { claimedExternalAccountId: expected }), ...(id ? { observedExternalAccountId: id } : {}),
        capabilities: ["payments", "refunds"], unavailable: ["fees", "chargebacks"] };

    },
    async readPage(scope, secret, cursor, retainEvidence) {
      validatePaymentCursor(cursor);
      const stamp = (iso: string) => iso.replace(/[-:T]/g, "").slice(0, 14);
      const xml = await query(secret, scope.environment, { start_date: stamp(cursor.from), end_date: stamp(new Date(Date.parse(cursor.to) - 1000).toISOString()),
        result_limit: "100", page_number: String(cursor.page - 1), result_order: "standard", condition: "pending,pendingsettlement,in_progress,abandoned,failed,canceled,complete,unknown" });
      await retainEvidence?.({ xml });
      const records = nmiXmlBlocks(xml, "transaction");
      if (records.length > 100) throw new Error("nmi_page_invalid");
      const observations: PaymentObservation[] = [];
      for (const record of records) {
        const id = nmiXmlValue(record, "transaction_id");
        if (!id) throw new Error("nmi_transaction_identity_missing");
        const refund = await parseNmiRefundEvidence(scope.externalAccountId, record);
        if (refund.refundActionCount) {
          const decision = classifyNmiRefund(refund);
          const rawAmount = refund.refundActions[0]?.amountRaw;
          const qualified = decision.eventCreationEligible && rawAmount !== null && rawAmount !== undefined && /^-?\d{1,20}(\.\d{1,9})?$/.test(rawAmount);
          observations.push({ sourceEventId: `nmi:${id}:refund`, transactionId: id, parentTransactionId: refund.originalTransactionId,
            kind: qualified ? "refund" : "unavailable", amount: qualified ? `-${rawAmount!.replace(/^-/, "")}` : null,
            currency: decision.currency, occurredAt: decision.occurredAt, qualification: qualified ? "processor_evidence" : "review_required", salesRevenue: false, raw: record });
        } else {
          const actions = nmiXmlBlocks(record, "action");
          const sale = actions.find(action => nmiXmlValue(action, "action_type") === "sale");
          const amount = sale && nmiXmlValue(sale, "amount");
          const currency = nmiXmlValue(record, "currency"), occurredAt = sale ? parseNmiTimestamp(nmiXmlValue(sale, "date")) : null;
          const qualified = Boolean(sale && nmiXmlValue(record, "condition") === "complete" && nmiXmlValue(sale, "response_code") === "100" && amount && /^\d{1,20}(\.\d{1,9})?$/.test(amount) && currency && /^[A-Z]{3}$/.test(currency) && occurredAt);
          observations.push({ sourceEventId: `nmi:${id}:payment`, transactionId: id, parentTransactionId: null, kind: qualified ? "payment" : "unavailable",
            amount: qualified ? amount! : null, currency, occurredAt,
            qualification: qualified ? "processor_evidence" : "review_required", salesRevenue: false, raw: record });
        }
      }
      return { observations, evidence: { xml }, next: records.length === 100 ? { ...cursor, page: cursor.page + 1 } : null };
    },
  };
}
