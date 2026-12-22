import { paymentScopeKey, type PaymentCursor, type PaymentPage, type PaymentProvider, type PaymentProviderAdapter, type PaymentScope, type PaymentVerification } from "./contracts.ts";

export type PaymentLease = { scheduleId: string; runId: string; leaseOwner: string; credentialId: string; scope: PaymentScope; cursor: PaymentCursor };
export interface PaymentRuntimeHost {
  claim(scheduleId: string): Promise<PaymentLease | null>;
  credential(lease: PaymentLease): Promise<string>;
  retain(lease: PaymentLease, evidence: unknown): Promise<{ storageReference: string; payloadHash: string; byteSize: number }>;
  commit(lease: PaymentLease, page: PaymentPage, evidence: { storageReference: string; payloadHash: string; byteSize: number }, verification?: PaymentVerification): Promise<unknown>;
  fail(lease: PaymentLease, code: string): Promise<void>;
}
export function validatePaymentCursor(cursor: PaymentCursor) {
  const from = Date.parse(cursor.from), to = Date.parse(cursor.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 86400000 ||
      !Number.isSafeInteger(cursor.page) || cursor.page < 1 || cursor.page > 100000 ||
      (cursor.after !== null && (typeof cursor.after !== "string" || cursor.after.length > 512))) throw new Error("payment_cursor_invalid");
}
export function validatePaymentPage(page: PaymentPage, previous: PaymentCursor) {
  if (!Array.isArray(page.observations) || page.observations.length > 200) throw new Error("payment_page_limit");
  for (const row of page.observations) {
    if (row.salesRevenue !== false || !row.sourceEventId || row.sourceEventId.length > 1024 || !row.transactionId ||
      !["payment", "refund", "processor_fee", "chargeback", "chargeback_reversal", "unavailable"].includes(row.kind) ||
      !["processor_evidence", "review_required"].includes(row.qualification) ||
      (row.amount !== null && !/^-?\d{1,20}(\.\d{1,9})?$/.test(row.amount)) ||
      (row.currency !== null && !/^[A-Z]{3}$/.test(row.currency)) ||
      (row.occurredAt !== null && !Number.isFinite(Date.parse(row.occurredAt))) ||
      (row.qualification === "processor_evidence" && (row.amount === null || row.currency === null || row.occurredAt === null))) throw new Error("payment_observation_invalid");
  }
  if (page.next) {
    validatePaymentCursor(page.next);
    if (page.next.from !== previous.from || page.next.to !== previous.to || page.next.page !== previous.page + 1 ||
      (page.next.after !== null && page.next.after === previous.after)) throw new Error("payment_cursor_not_advancing");
  }
}
/** One existing schedule lease, one bounded page; never executes from a UI request. */
export async function runPaymentSchedule(scheduleId: string, adapters: Partial<Record<PaymentProvider, PaymentProviderAdapter>>, host: PaymentRuntimeHost) {
  const lease = await host.claim(scheduleId);
  if (!lease) return { state: "not_claimed" as const };
  try {
    paymentScopeKey(lease.scope); validatePaymentCursor(lease.cursor);
    const adapter = adapters[lease.scope.provider];
    if (!adapter) throw new Error("payment_provider_unavailable");
    const secret = await host.credential(lease);
    const verification = await adapter.verify(secret, lease.scope.externalAccountId, lease.scope.environment);
    if (verification.externalAccountId !== lease.scope.externalAccountId) throw new Error("payment_identity_mismatch");
    const page = await adapter.readPage(lease.scope, secret, lease.cursor, async evidence => { await host.retain(lease, evidence); });
    // Retain evidence before validation/normalization commit. A bad page cannot advance a cursor.
    const evidence = await host.retain(lease, page.evidence);
    validatePaymentPage(page, lease.cursor);
    await host.commit(lease, page, evidence, verification);
    return { state: "completed" as const, records: page.observations.length, hasMore: Boolean(page.next) };
  } catch (error) {
    const code = error instanceof Error && /^[a-z][a-z0-9_]{0,79}$/.test(error.message) ? error.message : "payment_sync_failed";
    await host.fail(lease, code);
    return { state: "failed" as const, code };
  }
}
