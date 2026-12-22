import { authorizePaymentContext, type PaymentRequest } from "./payment-service";
import { requirePermission } from "../identity/authorization-gateway";
import type { TraceKitSessionContext } from "../identity/persistent-types";
import { paymentHealth } from "./payment-health";
import type { PaymentCapability } from "../../../api/src/connectors/payments/contracts.ts";

/** Same context authority for status, evidence rows and aggregate amounts. */
export async function paymentConnectionView(session: TraceKitSessionContext, connectionId: string, request: PaymentRequest) {
  if (!session.activeOrganization) throw new Error("payment_scope_denied");
  requirePermission(session, "connectors.view");
  const org = encodeURIComponent(session.activeOrganization.id), id = encodeURIComponent(connectionId);
  const connections = await request(`commerce_provider_connections?id=eq.${id}&organization_id=eq.${org}&metadata->>payment_onboarding_version=eq.1&select=id,account_id,provider,status,capabilities&limit=1`);
  const c = connections[0]; if (!c) throw new Error("payment_connection_unavailable");
  const accounts = await request(`commerce_provider_accounts?connection_id=eq.${id}&organization_id=eq.${org}&select=id,status,metadata&limit=2`);
  if (accounts.length !== 1) throw new Error("payment_account_ambiguous");
  const a = accounts[0], metadata = a.metadata as Record<string, unknown>;
  const scope = authorizePaymentContext(session, String(metadata.payment_context_id));
  if (String(c.account_id) !== scope.accountId) throw new Error("payment_scope_denied");
  const [credentials, schedules, bindings, gate] = await Promise.all([
    request(`commerce_provider_credentials?connection_id=eq.${id}&organization_id=eq.${org}&credential_type=eq.api_key&revoked_at=is.null&select=id&limit=2`),
    request(`commerce_sync_schedules?connection_id=eq.${id}&organization_id=eq.${org}&provider_account_id=eq.${encodeURIComponent(String(a.id))}&resource=eq.payment_transactions&select=id,enabled,activation_state,successful_through_at,payment_initial_through,last_completed_at,last_error_code,payment_attempts&limit=1`),
    request(`commerce_provider_account_bindings?connection_id=eq.${id}&organization_id=eq.${org}&provider_account_id=eq.${encodeURIComponent(String(a.id))}&state=eq.active&select=id&limit=2`),
    request("rpc/commerce_schedule_permitted", { method: "POST", body: JSON.stringify({ p_organization_id: session.activeOrganization.id, p_connection_id: connectionId }) }),
  ]);
  const s = schedules[0] || {}, capabilities = c.capabilities as { unavailable?: PaymentCapability[] };
  const health = paymentHealth({ provider: String(c.provider), connected: c.status === "connected", credentialActive: credentials.length === 1, scopeBound: bindings.length === 1,
    enabled: s.enabled === true && s.activation_state === "enabled", permitted: (gate[0] as unknown) === true,
    watermark: s.successful_through_at ? String(s.successful_through_at) : null, initialTarget: s.payment_initial_through ? String(s.payment_initial_through) : null, lastSuccessAt: s.last_completed_at ? String(s.last_completed_at) : null,
    errorCode: s.last_error_code ? String(s.last_error_code) : null, unavailable: capabilities.unavailable || [] });
  let observations: Record<string, unknown>[] = [];
  let canonicalFinancialEvents: Record<string, unknown>[] = [];
  let canonicalReportingStatus = "permission_required";
  if (session.effectivePermissions.includes("financials.view")) {
    requirePermission(session, "financials.view");
    observations = await request(`payment_transactions?organization_id=eq.${org}&connection_id=eq.${id}&provider_account_id=eq.${encodeURIComponent(String(a.id))}&business_context_id=eq.${encodeURIComponent(String(metadata.payment_context_id))}&select=id,source_event_id,event_type,amount::text,currency,transaction_ts,qualification,match_status&order=created_at.desc&limit=100`);
    try {
      const linked = await request("rpc/payment_canonical_events", { method: "POST", body: JSON.stringify({ p_actor: session.user.id, p_identity: session.externalWorkosUserId,
      p_membership: session.membership.id, p_org: scope.organizationId, p_context: String(metadata.payment_context_id), p_connection: connectionId }) });
      canonicalFinancialEvents = (Array.isArray(linked[0]) ? linked[0] : linked) as Record<string, unknown>[];
      canonicalReportingStatus = "available";
    } catch { canonicalReportingStatus = "unavailable"; }
  }
  return { connectionId, provider: String(c.provider), businessContextId: String(metadata.payment_context_id), health, observations, canonicalFinancialEvents, canonicalReportingStatus, ownershipState: metadata.payment_ownership_state || (c.provider === "nmi" ? "unverified" : "merchant_verified"), claimedMerchantGatewayId: metadata.payment_claimed_external_id || null,
    providerReportingDelay: c.provider === "paypal" ? "up_to_3_hours" : "not_measured", financialAuthority: "reconciliation_only", salesRevenue: false, economicProjection: "unavailable", attempts: Number(s.payment_attempts || 0) };
}
