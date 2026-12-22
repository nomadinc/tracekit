import { nmiKeyFingerprint } from "./nmi-key-binding";
import { decryptCommerceCredential } from "./credential-crypto";
import { sha256Hex, type CommerceEvidenceStore } from "./evidence-store";
import type { PaymentRuntimeHost, PaymentLease } from "../../../api/src/connectors/payments/runtime.ts";
import type { PaymentRequest } from "./payment-service";

export function paymentRuntimeHost(deps: { request: PaymentRequest; evidence: CommerceEvidenceStore; key: { bytes: Uint8Array; id: string }; workerId: string; now?: () => Date }): PaymentRuntimeHost {
  const rpc = async (name: string, body: Record<string, unknown>) => (await deps.request(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) }))[0];
  return {
    async claim(scheduleId) {
      return (await rpc("payment_claim_schedule", { p_schedule: scheduleId, p_owner: deps.workerId, p_now: (deps.now?.() || new Date()).toISOString() }) || null) as PaymentLease | null;
    },
    async credential(lease) {
      // No global/platform fallback. Pin the exact active version claimed by the database.
      const rows = await deps.request(`commerce_provider_credentials?id=eq.${encodeURIComponent(lease.credentialId)}&organization_id=eq.${encodeURIComponent(lease.scope.organizationId)}&connection_id=eq.${encodeURIComponent(lease.scope.connectionId)}&credential_type=eq.api_key&revoked_at=is.null&select=encryption_key_id,encryption_version,secret_iv,secret_ciphertext&limit=2`);
      const row = rows[0];
      if (rows.length !== 1 || String(row.encryption_key_id) !== deps.key.id) throw new Error("payment_credential_unavailable");
      const bytes = (value: unknown) => Uint8Array.from(Buffer.from(String(value).replace(/^\\x/, ""), "hex"));
      const secret = await decryptCommerceCredential({ keyId: deps.key.id, encryptionVersion: Number(row.encryption_version), iv: bytes(row.secret_iv), ciphertext: bytes(row.secret_ciphertext) }, deps.key.bytes);
      if (lease.scope.provider === "nmi") {
        const accounts = await deps.request(`commerce_provider_accounts?id=eq.${encodeURIComponent(lease.scope.providerAccountId)}&organization_id=eq.${encodeURIComponent(lease.scope.organizationId)}&connection_id=eq.${encodeURIComponent(lease.scope.connectionId)}&select=metadata&limit=1`);
        const metadata = accounts[0]?.metadata as Record<string, unknown> | undefined;
        if ((metadata?.payment_key_fingerprint || lease.scope.externalAccountId.startsWith("provisional:nmi-access:")) && (metadata?.payment_fingerprint_key_id !== deps.key.id || metadata?.payment_key_fingerprint !== await nmiKeyFingerprint(secret, lease.scope.environment, deps.key.bytes))) throw new Error("nmi_credential_binding_changed");
      }
      return secret;
    },
    async retain(lease, evidence) {
      const payload = new TextEncoder().encode(JSON.stringify(evidence));
      if (payload.byteLength > 4000000) throw new Error("payment_evidence_limit");
      const stored = await deps.evidence.putImmutable({ organizationId: lease.scope.organizationId, connectionId: lease.scope.connectionId, providerAccountId: lease.scope.providerAccountId, sourceObjectType: "payment_page", payload, contentType: "application/json" });
      await rpc("payment_retain_evidence", { p_schedule: lease.scheduleId, p_owner: lease.leaseOwner, p_run: lease.runId, p_evidence: stored });
      return stored;
    },
    async commit(lease, page, evidence, verification) {
      const rows = await Promise.all(page.observations.map(async row => ({
        sourceEventId: row.sourceEventId, transactionId: row.transactionId, parentTransactionId: row.parentTransactionId,
        kind: row.kind, amount: row.amount, currency: row.currency, occurredAt: row.occurredAt,
        qualification: (lease.scope.provider === "nmi" && verification?.ownershipState !== "merchant_verified") ? "review_required" : row.qualification, salesRevenue: false,
        fingerprint: await sha256Hex(new TextEncoder().encode(JSON.stringify([row.sourceEventId, row.transactionId, row.parentTransactionId, row.kind, row.amount, row.currency, row.occurredAt]))),
      })));
      return rpc("payment_commit_page", { p_schedule: lease.scheduleId, p_owner: lease.leaseOwner, p_run: lease.runId, p_credential: lease.credentialId,
        p_expected: lease.cursor, p_next: page.next, p_evidence: evidence, p_rows: rows,
        p_verification: verification ? { supported: verification.capabilities, unavailable: verification.unavailable, ownership_state: verification.ownershipState || (lease.scope.provider === "nmi" ? "unverified" : "merchant_verified"), ...(verification.observedExternalAccountId ? { observed_gateway_id: verification.observedExternalAccountId } : {}) } : null });
    },
    async fail(lease, code) { await rpc("payment_fail_page", { p_schedule: lease.scheduleId, p_owner: lease.leaseOwner, p_run: lease.runId, p_code: code }); },
  };
}
