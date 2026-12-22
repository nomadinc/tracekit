import { requireOrganizationAccess, requirePermission, AuthorizationDeniedError } from "../identity/authorization-gateway";
import type { TraceKitSessionContext } from "../identity/persistent-types";
import { nmiKeyFingerprint } from "./nmi-key-binding";
import { encryptCommerceCredential } from "./credential-crypto";
import type { PaymentProvider, PaymentProviderAdapter } from "../../../api/src/connectors/payments/contracts.ts";

export type PaymentRequest = (path: string, init?: RequestInit) => Promise<Record<string, unknown>[]>;
export type PaymentSetup = { provider: PaymentProvider; environment: "live" | "sandbox"; displayName: string;
  externalAccountId: string; businessContextId: string; importFrom: string; setupRequestId: string; secret: string; merchantOwnershipConfirmed?: boolean; assuranceMode?: "credential_scoped" };
export function authorizePaymentContext(session: TraceKitSessionContext, contextId: string, manage = false) {
  requirePermission(session, manage ? "connectors.manage" : "connectors.view");
  if (!session.activeOrganization || session.assurance.impersonated) throw new AuthorizationDeniedError();
  const org = requireOrganizationAccess(session, session.activeOrganization.id);
  if (org.accountId !== session.activeAccount.id || !session.accessibleBusinessContexts.some(context => context.id === contextId && context.organizationId === org.id)) throw new AuthorizationDeniedError();
  return { organizationId: org.id, accountId: org.accountId };
}
/** Provider verification precedes one atomic database setup; interrupted writes roll back as a unit. */
export async function onboardPaymentProvider(session: TraceKitSessionContext, input: PaymentSetup, deps: {
  request: PaymentRequest; adapters: Partial<Record<PaymentProvider, PaymentProviderAdapter>>; key: { bytes: Uint8Array; id: string };
}) {
  const scope = authorizePaymentContext(session, input.businessContextId, true);
  requirePermission(session, "imports.manage");
  if (input.provider !== "nmi" || input.assuranceMode !== "credential_scoped") requirePermission(session, "financials.reconcile");
  const adapter = deps.adapters[input.provider];
  if (!adapter || !["live", "sandbox"].includes(input.environment) || !/^[0-9a-f-]{36}$/.test(input.setupRequestId) ||
    !input.displayName?.trim() || input.displayName.length > 120 || !input.externalAccountId?.trim() || input.externalAccountId.length > 200 ||
    !input.secret || input.secret.length > 16000 || !/^\d{4}-\d{2}-\d{2}$/.test(input.importFrom)) throw new Error("payment_setup_invalid");
  const importFrom = `${input.importFrom}T00:00:00.000Z`;
  if (!Number.isFinite(Date.parse(importFrom)) || new Date(importFrom).toISOString() !== importFrom || Date.parse(importFrom) > Date.now() || input.importFrom < "2000-01-01") throw new Error("payment_import_date_invalid");
  const accessMode = input.provider === "nmi" && input.assuranceMode === "credential_scoped";
  const namespace = accessMode ? `provisional:nmi-access:${crypto.randomUUID()}` : input.externalAccountId;
  const verified = await adapter.verify(input.secret, namespace, input.environment);
  if (input.provider === "nmi" && !["merchant_verified", "credential_scoped"].includes(verified.ownershipState || "")) throw new Error("nmi_identity_assurance_unavailable");
  const accessOnly = input.provider === "nmi" && verified.ownershipState === "credential_scoped";
  if (accessOnly) {
    if (verified.observedExternalAccountId && verified.observedExternalAccountId !== input.externalAccountId) throw new Error("nmi_merchant_identity_mismatch");
    if (input.merchantOwnershipConfirmed !== true || !accessMode || verified.externalAccountId !== namespace || !/^[A-Za-z0-9_-]{1,100}$/.test(input.externalAccountId)) throw new Error("nmi_merchant_confirmation_required");
  } else if (verified.externalAccountId !== input.externalAccountId) throw new Error("payment_identity_mismatch");
  const fingerprint = input.provider === "nmi" ? await nmiKeyFingerprint(input.secret, input.environment, deps.key.bytes) : null;
  const encrypted = await encryptCommerceCredential(input.secret, deps.key.bytes, deps.key.id);
  const result = await deps.request(accessOnly ? "rpc/payment_onboard_nmi_access_v1" : "rpc/payment_onboard_connection", { method: "POST", body: JSON.stringify({
    p_actor: session.user.id, p_identity: session.externalWorkosUserId, p_membership: session.membership.id,
    p_org: scope.organizationId, p_context: input.businessContextId, p_request: input.setupRequestId,
    p_provider: input.provider, p_environment: input.environment, p_label: input.displayName.trim(), p_external: verified.externalAccountId,
    p_import_from: importFrom, p_capabilities: { supported: verified.capabilities, unavailable: verified.unavailable,
      ...(accessOnly ? { ownership_state: "credential_scoped", identity_method: verified.identityMethod, claimed_gateway_id: input.externalAccountId, merchant_confirmation: true, credential_fingerprint: fingerprint, fingerprint_key_id: deps.key.id, namespace_version: 1 } : { ownership_state: "merchant_verified", ...(verified.identityMethod ? { identity_method: verified.identityMethod } : {}), ...(input.provider === "nmi" ? { credential_fingerprint: fingerprint, fingerprint_key_id: deps.key.id } : {}) }) },
    p_encrypted: { keyId: encrypted.keyId, version: encrypted.encryptionVersion, iv: `\\x${Buffer.from(encrypted.iv).toString("hex")}`, ciphertext: `\\x${Buffer.from(encrypted.ciphertext).toString("hex")}` },
  }) });
  if (!result[0]?.connectionId) throw new Error("payment_setup_acknowledgement_missing");
  return { connectionId: String(result[0].connectionId), providerAccountId: String(result[0].providerAccountId), reused: result[0].reused === true };
}
