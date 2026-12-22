import type { PaymentCapability, PaymentHealth } from "../../../api/src/connectors/payments/contracts.ts";
export function paymentHealth(input: { connected: boolean; credentialActive: boolean; scopeBound: boolean; enabled: boolean; permitted: boolean;
  watermark: string | null; initialTarget?: string | null; lastSuccessAt: string | null; errorCode: string | null; unavailable: PaymentCapability[] }, now = Date.now()): PaymentHealth {
  const connected = input.connected && input.credentialActive && input.scopeBound;
  const initialImportComplete = connected && input.watermark !== null && Boolean(input.initialTarget) && Date.parse(input.watermark) >= Date.parse(input.initialTarget!);
  const automaticSyncEnabled = connected && input.enabled && input.permitted;
  return { connected, initialImportComplete, automaticSyncEnabled,
    // Financial dashboard coverage is distinct from connection/snapshot readiness.
    dashboardReady: false, // Economic dashboard projection is unavailable for this evidence-only slice.
    lastSuccessAt: input.lastSuccessAt, errorCode: input.errorCode, unavailable: input.unavailable };
}
