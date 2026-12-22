import assert from "node:assert/strict";
import test from "node:test";
import { paymentHealth } from "../lib/commerce/payment-health";
import { authorizePaymentContext } from "../lib/commerce/payment-service";
import type { TraceKitSessionContext } from "../lib/identity/persistent-types";

const now = Date.parse("2026-12-22T14:00:00Z");
test("unsupported fees and chargebacks do not block connected and automatic-ingestion states", () => {
  const health = paymentHealth({ connected: true, credentialActive: true, scopeBound: true, enabled: true, permitted: true,
    watermark: new Date(now).toISOString(), initialTarget: new Date(now - 1000).toISOString(), lastSuccessAt: new Date(now).toISOString(), errorCode: null, unavailable: ["fees", "chargebacks"] }, now);
  assert.equal(health.connected, true); assert.equal(health.initialImportComplete, true); assert.equal(health.automaticSyncEnabled, true);
  assert.equal(health.dashboardReady, false); assert.deepEqual(health.unavailable, ["fees", "chargebacks"]);
});
test("a credential and a completed page do not imply initial import or automatic sync", () => {
  const health = paymentHealth({ connected: true, credentialActive: true, scopeBound: true, enabled: false, permitted: false,
    watermark: "2026-01-02T00:00:00Z", initialTarget: "2026-12-22T14:00:00Z", lastSuccessAt: new Date(now).toISOString(), errorCode: null, unavailable: [] }, now);
  assert.equal(health.connected, true); assert.equal(health.initialImportComplete, false); assert.equal(health.automaticSyncEnabled, false); assert.equal(health.dashboardReady, false);
});
test("server context authority rejects a foreign tenant, impersonation and missing permission", () => {
  const base = { user: { status: "active" }, activeOrganization: { id: "org-a", accountId: "account-a" }, activeAccount: { id: "account-a" },
    availableOrganizations: [{ id: "org-a", accountId: "account-a" }], accessibleBusinessContexts: [{ id: "context-a", organizationId: "org-a" }],
    membership: { status: "active" }, effectivePermissions: ["connectors.manage", "connectors.view"], assurance: { impersonated: false } } as unknown as TraceKitSessionContext;
  assert.deepEqual(authorizePaymentContext(base, "context-a", true), { organizationId: "org-a", accountId: "account-a" });
  assert.throws(() => authorizePaymentContext(base, "context-b", true), /unavailable/);
  assert.throws(() => authorizePaymentContext({ ...base, effectivePermissions: [] }, "context-a", true), /unavailable/);
  assert.throws(() => authorizePaymentContext({ ...base, assurance: { ...base.assurance, impersonated: true } }, "context-a", true), /unavailable/);
});
