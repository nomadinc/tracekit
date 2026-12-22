import type { PaymentCapability, PaymentHealth } from "../../../api/src/connectors/payments/contracts.ts";
export function paymentHealth(input: { provider?: string; connected: boolean; credentialActive: boolean; scopeBound: boolean; enabled: boolean; permitted: boolean;
  watermark: string | null; initialTarget?: string | null; lastSuccessAt: string | null; errorCode: string | null; unavailable: PaymentCapability[] }, now = Date.now()): PaymentHealth {
  const connected = input.connected && input.credentialActive && input.scopeBound;
  const initialImportComplete = connected && input.watermark !== null && Boolean(input.initialTarget) && Date.parse(input.watermark) >= Date.parse(input.initialTarget!)
    && (input.provider !== "paypal" || (input.lastSuccessAt !== null && Date.parse(input.lastSuccessAt) >= Date.parse(input.initialTarget!) + 3 * 3600000
      && Date.parse(input.watermark) >= Date.parse(input.initialTarget!) + 3 * 3600000));
  const automaticSyncEnabled = connected && input.enabled && input.permitted;
  const errorCode = input.errorCode || (automaticSyncEnabled && input.lastSuccessAt && Date.parse(input.lastSuccessAt) < now - 30 * 60000 ? "payment_sync_stale" : null);
  return { connected, initialImportComplete, automaticSyncEnabled,
    // Financial dashboard coverage is distinct from connection/snapshot readiness.
    dashboardReady: false, // Economic dashboard projection is unavailable for this evidence-only slice.
    lastSuccessAt: input.lastSuccessAt, errorCode, unavailable: input.unavailable };
}
