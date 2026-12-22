import { buildPaypalLedgerEventsFromRecord, fetchPaypalAccessToken, fetchPaypalTransactionPage, paypalBaseUrlForEnvironment, paypalTransactionDetails, stablePaypalRecordId } from "../../paypal.ts";
import type { PaymentObservation, PaymentProviderAdapter, PaymentScope } from "./contracts.ts";
import { validatePaymentCursor } from "./runtime.ts";

function credential(secret: string) {
  const parsed = JSON.parse(secret) as { clientId?: string; clientSecret?: string };
  if (!parsed.clientId || !parsed.clientSecret || parsed.clientId.length > 512 || parsed.clientSecret.length > 4096) throw new Error("paypal_credential_invalid");
  return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
}
/** Reuses the accepted PayPal reader and economic classifiers. No legacy writes. */
export function paypalPaymentAdapter(transport: typeof fetch = fetch): PaymentProviderAdapter {
  // Only provider-supported reporting-envelope/balance identity binds ownership.
  // Transaction counterparty and payer IDs are deliberately not consulted.
  async function reportingIdentity(report: any, token: string, environment: PaymentScope["environment"]) {
    if (report.account_number !== undefined && (typeof report.account_number !== "string" || !report.account_number.trim())) throw new Error("paypal_merchant_identity_unavailable");
    if (typeof report.account_number === "string") return report.account_number.trim();
    const response = await transport(`${paypalBaseUrlForEnvironment(environment)}/v1/reporting/balances`, {
      method: "GET", headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("paypal_merchant_identity_unavailable");
    const balances = await response.json() as { account_id?: unknown };
    if (typeof balances.account_id !== "string" || !balances.account_id.trim()) throw new Error("paypal_merchant_identity_unavailable");
    return balances.account_id.trim();
  }
  async function identity(secret: string, expected: string, environment: PaymentScope["environment"]) {
    const token = await fetchPaypalAccessToken({ ...credential(secret), environment, fetchImpl: transport });
    const now = new Date();
    const report = await fetchPaypalTransactionPage({ baseUrl: paypalBaseUrlForEnvironment(environment), accessToken: token.access_token,
      startDate: new Date(now.getTime() - 86400000).toISOString(), endDate: now.toISOString(), page: 1, pageSize: 1, fetchImpl: transport });
    const accountId = await reportingIdentity(report, token.access_token, environment);
    if (accountId !== expected) throw new Error("paypal_merchant_identity_mismatch");
    return { externalAccountId: accountId, capabilities: ["payments", "refunds", "fees"] as ("payments" | "refunds" | "fees")[],
      unavailable: ["chargebacks"] as "chargebacks"[] };
  }
  return {
    verify: identity,
    async readPage(scope, secret, cursor, retainEvidence) {
      validatePaymentCursor(cursor);
      const token = await fetchPaypalAccessToken({ ...credential(secret), environment: scope.environment, fetchImpl: transport });
      const report = await fetchPaypalTransactionPage({ baseUrl: paypalBaseUrlForEnvironment(scope.environment), accessToken: token.access_token,
        startDate: cursor.from, endDate: new Date(Date.parse(cursor.to) - 1).toISOString(), page: cursor.page, pageSize: 100, fetchImpl: transport });
      await retainEvidence?.(report);
      if (await reportingIdentity(report, token.access_token, scope.environment) !== scope.externalAccountId) throw new Error("paypal_merchant_identity_mismatch");
      const records = paypalTransactionDetails(report);
      if (records.length > 100 || !Array.isArray(report.transaction_details)) throw new Error("paypal_page_invalid");
      const observations: PaymentObservation[] = [];
      for (const record of records) {
        const events = buildPaypalLedgerEventsFromRecord(record, { accountId: scope.externalAccountId });
        const info = record.transaction_info || {};
        if (!events.length) observations.push({ sourceEventId: stablePaypalRecordId(record, scope.externalAccountId), transactionId: String(info.transaction_id || "unknown"), parentTransactionId: null,
          kind: "unavailable", amount: null, currency: null, occurredAt: null, qualification: "review_required", salesRevenue: false, raw: record });
        for (const event of events) {
          const kind = event.ledgerType === "sale" ? "payment" : event.ledgerType === "refund" ? "refund" : event.ledgerType === "processor_fee" ? "processor_fee" : "unavailable";
          const money = kind === "processor_fee" ? info.fee_amount : info.transaction_amount;
          const decimal = typeof money?.value === "string" && /^-?\d{1,20}(\.\d{1,9})?$/.test(money.value) ? money.value : null;
          const amount = decimal === null ? null : (kind === "refund" || kind === "processor_fee") ? `-${decimal.replace(/^-/, "")}` : decimal;
          const currency = /^[A-Z]{3}$/.test(String(money?.currency_code)) ? String(money.currency_code) : null;
          const occurredAt = info.transaction_initiation_date || info.transaction_updated_date ? event.occurredAt || null : null;
          const qualified = kind !== "unavailable" && amount !== null && currency !== null && occurredAt !== null && Boolean(info.transaction_id);
          observations.push({ sourceEventId: JSON.stringify(["paypal", info.transaction_id || stablePaypalRecordId(record, scope.externalAccountId), info.transaction_event_code || null, event.ledgerType, info.transaction_initiation_date || null]),
            transactionId: String(info.transaction_id || event.transactionId), parentTransactionId: event.parentTransactionId || null,
            kind: qualified ? kind : "unavailable", amount: qualified ? amount : null, currency, occurredAt,
            qualification: qualified ? "processor_evidence" : "review_required", salesRevenue: false, raw: record });
        }
      }
      const pages = Number(report.total_pages);
      if (!Number.isSafeInteger(pages) || (pages < cursor.page && !(pages === 0 && cursor.page === 1 && records.length === 0))) throw new Error("paypal_pagination_invalid");
      return { observations, evidence: report, next: cursor.page < pages ? { ...cursor, page: cursor.page + 1 } : null };
    },
  };
}
