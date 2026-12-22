import "server-only";
import { paypalPaymentAdapter } from "../../../api/src/connectors/payments/paypal-adapter.ts";
import { nmiPaymentAdapter } from "../../../api/src/connectors/payments/nmi-adapter.ts";
import { StripePaymentAdapter } from "../../../api/src/connectors/stripe/payment-adapter.ts";
import { runPaymentSchedule } from "../../../api/src/connectors/payments/runtime.ts";
import type { PaymentProvider, PaymentProviderAdapter } from "../../../api/src/connectors/payments/contracts.ts";
import { randomUUID } from "node:crypto";
import { decodeCommerceCredentialKey } from "./credential-crypto";
import { commercePersistenceRequest } from "./supabase-control-repository";
import { SupabaseCommerceEvidenceStore } from "./supabase-evidence-store";
import { paymentRuntimeHost } from "./payment-host-core";

function pacedTransport(): typeof fetch {
  let tail = Promise.resolve(), next = 0;
  return async (input, init) => {
    const turn = tail.then(async () => { const delay = Math.max(0, next - Date.now()); if (delay) await new Promise(resolve => setTimeout(resolve, delay)); next = Date.now() + 200; });
    tail = turn.catch(() => {}); await turn;
    return fetch(input, init);
  };
}
export const paymentAdapters: Partial<Record<PaymentProvider, PaymentProviderAdapter>> = { paypal: paypalPaymentAdapter(pacedTransport()), nmi: nmiPaymentAdapter(pacedTransport()), stripe: new StripePaymentAdapter({ transport: pacedTransport() }) };
export function paymentEncryptionKey() {
  const id = process.env.COMMERCE_CREDENTIALS_KEY_ID || "";
  if (!id) throw new Error("payment_encryption_unavailable");
  return { id, bytes: decodeCommerceCredentialKey(process.env.COMMERCE_CREDENTIALS_ENC_KEY) };
}
export async function runDuePaymentSchedules() {
  const host = paymentRuntimeHost({ request: commercePersistenceRequest, evidence: new SupabaseCommerceEvidenceStore(), key: paymentEncryptionKey(), workerId: `payment:${randomUUID()}` });
  const rows = await commercePersistenceRequest(`commerce_sync_schedules?resource=eq.payment_transactions&enabled=eq.true&activation_state=eq.enabled&payment_attempts=lt.4&next_overlap_at=lte.${encodeURIComponent(new Date().toISOString())}&select=id&order=next_overlap_at.asc&limit=12`);
  return Promise.all(rows.map(row => runPaymentSchedule(String(row.id), paymentAdapters, host)));
}
