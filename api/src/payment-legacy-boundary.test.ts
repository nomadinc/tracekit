import assert from "node:assert/strict";
import test from "node:test";
import { adminAuthError, legacyPaymentRequiresAdmin } from "./admin-auth.ts";
test("legacy payment controls require server admin credentials without changing authorized legacy behavior", async () => {
  for (const path of ["paypal/status", "paypal/run-now", "nmi/status", "nmi-lifeheater14090/import-one-page-classic", "nmi-lifeheater14090/debug-classic"]) {
    const request = new Request(`https://worker.invalid/v1/integrations/${path}`);
    assert.equal(await legacyPaymentRequiresAdmin(request), true);
    assert.equal(adminAuthError(request, { TK_SECRET_KEY: "synthetic" })?.status, 401);
    assert.equal(adminAuthError(new Request(request, { headers: { "x-tk-secret": "synthetic" } }), { TK_SECRET_KEY: "synthetic" }), null);
  }
  for (const platform of ["paypal", "PAYPAL:merchant", "nmi", "nmi:merchant"]) {
    const request = new Request("https://worker.invalid/v1/integrations/save-credentials", { method: "POST", body: JSON.stringify({ platform }) });
    assert.equal(await legacyPaymentRequiresAdmin(request), true);
    assert.equal((await request.json()).platform, platform); // Guard never consumes the handler body.
  }
  assert.equal(await legacyPaymentRequiresAdmin(new Request("https://worker.invalid/v1/integrations/paypal/status", { method: "OPTIONS" })), false);
});
