/** Existing host boundary. externalAccountId is a provider merchant ID or an explicitly credential-scoped access identity; assurance is never inferred from a label. */
export type PaymentProvider = "paypal" | "nmi" | "stripe";
export type PaymentScope = Readonly<{
  accountId: string; organizationId: string; connectionId: string;
  providerAccountId: string; businessContextId: string;
  externalAccountId: string; provider: PaymentProvider; environment: "live" | "sandbox";
}>;
export type PaymentCapability = "payments" | "refunds" | "fees" | "chargebacks";
export type PaymentVerification = {
  externalAccountId: string; capabilities: PaymentCapability[];
  unavailable: PaymentCapability[];
  /** Access assurance is distinct from a provider-verified merchant identity. */
  ownershipState?: "merchant_verified" | "credential_scoped";
  claimedExternalAccountId?: string;
  observedExternalAccountId?: string;
  identityMethod?: "provider_profile" | "merchant_query_access";
};
export type PaymentCursor = { from: string; to: string; page: number; after: string | null };
/** Observations are reconciliation evidence. They NEVER recognize sales revenue. */
export type PaymentObservation = {
  sourceEventId: string; transactionId: string; parentTransactionId: string | null;
  kind: "payment" | "refund" | "processor_fee" | "chargeback" | "chargeback_reversal" | "unavailable";
  amount: string | null; currency: string | null; occurredAt: string | null;
  qualification: "processor_evidence" | "review_required";
  salesRevenue: false; raw: unknown;
};
export type PaymentPage = { observations: PaymentObservation[]; evidence: unknown; next: PaymentCursor | null };
export interface PaymentProviderAdapter {
  verify(secret: string, expectedExternalAccountId: string, environment: PaymentScope["environment"]): Promise<PaymentVerification>;
  readPage(scope: PaymentScope, secret: string, cursor: PaymentCursor, retainEvidence?: (evidence: unknown) => Promise<void>): Promise<PaymentPage>;
}
export type PaymentHealth = {
  connected: boolean; initialImportComplete: boolean; automaticSyncEnabled: boolean;
  dashboardReady: boolean; lastSuccessAt: string | null; errorCode: string | null;
  unavailable: PaymentCapability[];
};
export function paymentScopeKey(scope: PaymentScope): string {
  if (Object.values(scope).some(value => typeof value !== "string" || !value.trim())) throw new Error("payment_scope_required");
  return JSON.stringify([scope.accountId, scope.organizationId, scope.connectionId, scope.providerAccountId, scope.businessContextId, scope.provider, scope.environment, scope.externalAccountId]);
}
