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

test("PayPal and Stripe connection status survives unavailable canonical reporting and absent NMI", async () => {
  const { paymentConnectionView } = await import("../lib/commerce/payment-view");
  const session = { user: { id: "actor", status: "active" }, externalWorkosUserId: "identity", activeOrganization: { id: "org-a", accountId: "account-a" }, activeAccount: { id: "account-a" },
    availableOrganizations: [{ id: "org-a", accountId: "account-a" }], accessibleBusinessContexts: [{ id: "context-a", organizationId: "org-a" }],
    membership: { id: "membership", status: "active" }, effectivePermissions: ["connectors.view", "financials.view"], assurance: { impersonated: false } } as unknown as TraceKitSessionContext;
  for (const provider of ["paypal", "stripe"]) {
    const paths: string[] = [];
    const request = async (path: string): Promise<Record<string, unknown>[]> => {
      paths.push(path);
      if (path.startsWith("commerce_provider_connections?")) return [{id:"connection",account_id:"account-a",provider,status:"connected",capabilities:{unavailable:["chargebacks"]}}];
      if (path.startsWith("commerce_provider_accounts?")) return [{id:"merchant",status:"active",metadata:{payment_context_id:"context-a"}}];
      if (path.startsWith("commerce_provider_credentials?") || path.startsWith("commerce_provider_account_bindings?")) return [{id:"scoped"}];
      if (path.startsWith("commerce_sync_schedules?")) return [{enabled:true,activation_state:"enabled",successful_through_at:new Date().toISOString(),payment_initial_through:"2026-01-01T00:00:00Z",last_completed_at:new Date().toISOString()}];
      if (path === "rpc/commerce_schedule_permitted") return [true] as unknown as Record<string,unknown>[];
      if (path === "rpc/payment_canonical_events") throw new Error("canonical service unavailable");
      if (path.startsWith("payment_transactions?")) return [];
      throw new Error("unexpected request");
    };
    const view = await paymentConnectionView(session,"connection",request);
    assert.equal(view.health.connected,true); assert.equal(view.health.initialImportComplete,true); assert.equal(view.health.automaticSyncEnabled,true);
    assert.equal(view.health.dashboardReady,false); assert.equal(view.canonicalReportingStatus,"unavailable"); assert.equal(view.salesRevenue,false);
    assert.ok(paths.every(path => !path.includes("nmi")));
    paths.length=0;
    const projected = await paymentConnectionView({...session,effectivePermissions:["connectors.view"]},"connection",request);
    assert.equal(projected.health.connected,true); assert.deepEqual(projected.observations,[]); assert.deepEqual(projected.canonicalFinancialEvents,[]);
    assert.ok(paths.every(path => !path.startsWith("payment_transactions?") && path!=="rpc/payment_canonical_events"));
  }
});


test("PayPal initial completion waits for a successful sweep after reporting delay", () => {
  const input = {provider:"paypal",connected:true,credentialActive:true,scopeBound:true,enabled:true,permitted:true,watermark:new Date(now).toISOString(),initialTarget:new Date(now).toISOString(),lastSuccessAt:new Date(now).toISOString(),errorCode:null,unavailable:[]};
  assert.equal(paymentHealth(input,now).initialImportComplete,false);
  assert.equal(paymentHealth({...input,provider:"stripe"},now).initialImportComplete,true);
  assert.equal(paymentHealth(input,now+4*3600000).initialImportComplete,false,'elapsed time without a new successful sweep is insufficient');
  assert.equal(paymentHealth({...input,watermark:new Date(now+3*3600000).toISOString(),lastSuccessAt:new Date(now+3*3600000).toISOString()},now+3*3600000).initialImportComplete,true);
  assert.equal(paymentHealth(input,now).automaticSyncEnabled,true);
});
