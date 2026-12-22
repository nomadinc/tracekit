import type { ConnectionExperience } from "./integration-experience";
import type { PaymentCapability } from "../../../api/src/connectors/payments/contracts.ts";
import { paymentHealth } from "./payment-health";
type Row = Record<string, unknown>;
export function applyPaymentExperience(experience: ConnectionExperience, input: { connection: Row; accounts: Row[]; credentials: Row[]; bindings: Row[]; schedules: Row[]; controls: Row[]; pauses: Row[] }, now = Date.now()): ConnectionExperience {
  const schedule = input.schedules[0] || {}, capabilities = input.connection.capabilities as { supported?: string[]; unavailable?: PaymentCapability[] };
  const accessOnly = input.connection.provider === "nmi" && (input.accounts[0]?.metadata as Record<string, unknown> | undefined)?.payment_ownership_state !== "merchant_verified";
  const text = (value: unknown) => value == null ? null : String(value);
  const health = paymentHealth({ provider: String(input.connection.provider), connected: input.connection.status === "connected", credentialActive: input.credentials.some(row => row.credential_type === "api_key" && !row.revoked_at),
    scopeBound: input.accounts.length === 1 && input.accounts[0].status === "active" && input.bindings.length === 1,
    enabled: schedule.enabled === true && schedule.activation_state === "enabled", permitted: input.controls[0]?.activation_state === "enabled" && !input.pauses[0]?.paused,
    watermark: text(schedule.successful_through_at), initialTarget: text(schedule.payment_initial_through), lastSuccessAt: text(schedule.last_completed_at), errorCode: text(schedule.last_error_code), unavailable: capabilities.unavailable || [] }, now);
  const fresh = health.lastSuccessAt !== null && Date.parse(health.lastSuccessAt) >= now - 30 * 60000;
  const active = Boolean(schedule.lease_owner && Date.parse(String(schedule.lease_expires_at)) > now);
  const gates = [["connected", "Connected", health.connected], ["initial_import", "Initial Import Complete", health.initialImportComplete], ["automatic_sync", "Automatic Sync Enabled", health.automaticSyncEnabled], ["dashboard", "Dashboard Ready", health.dashboardReady]] as const;
  return { ...experience,
    capabilities: (["payments", "refunds", "fees", "chargebacks"] as PaymentCapability[]).map(name => ({ name, state: capabilities.supported?.includes(name) ? "supported" as const : "unavailable" as const,
      reason: capabilities.supported?.includes(name) ? "Bounded provider evidence is supported; economic dashboard publication remains separately qualified." : "This financial coverage is unavailable for this connection." })),
    readiness: gates.map(([id, label, passed]) => ({ id, label, status: passed ? "passed" : "pending", explanation: id === "dashboard" ? "Qualified economic dashboard publication is unavailable; connected accounts can still ingest reconciliation evidence." : id === "automatic_sync" ? "Uses the workspace's existing scheduler controls and connection pause state." : id === "initial_import" ? input.connection.provider === "paypal" ? "Requires durable initial coverage and a successful sweep after PayPal’s reporting delay of up to three hours." : "Requires durable coverage through the original setup target." : accessOnly ? "Requires authenticated Query access, an active tenant-scoped credential binding and merchant-side confirmation. Gateway ownership verification remains pending." : "Requires verified identity, an active scoped credential and an ownership binding.", evidenceAt: health.lastSuccessAt })),
    productionReadiness: { ...experience.productionReadiness, schedulerState: health.automaticSyncEnabled ? "enabled" : String(schedule.activation_state || "disabled") as "disabled" | "ready" | "paused", blockers: [...(!health.automaticSyncEnabled ? ["Automatic synchronization is held by connection or workspace controls."] : []), "Economic dashboard publication unavailable."] },
    freshness: { ...experience.freshness, status: health.errorCode ? "failed" : !health.lastSuccessAt || !health.initialImportComplete ? "unknown" : fresh ? "current" : "stale", lastSuccessfulAt: health.lastSuccessAt,
      lastAttemptedAt: text(schedule.last_enqueued_at), lastNormalizedRecordAt: health.lastSuccessAt, stoppingReason: health.errorCode || (!health.initialImportComplete ? "initial_import_pending" : null) },
    diagnostics: { ...experience.diagnostics, latestRequestStatus: health.errorCode ? "failed" : health.lastSuccessAt ? "succeeded" : null, sanitizedError: health.errorCode,
      retryCount: Number(schedule.payment_attempts || 0), activeRun: active, leaseOwnerPresent: active, stalled: Boolean(schedule.lease_owner && !active) },
  };
}
