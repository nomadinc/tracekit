import assert from "node:assert/strict";
import test from "node:test";
import { nmiPaymentAdapter } from "./connectors/payments/nmi-adapter.ts";
function adapter(profile = "<merchant><company>Same company label</company><time_zone>UTC</time_zone></merchant>", denyTransactions = false) {
  return nmiPaymentAdapter(async (_url, init) => {
    const params = new URLSearchParams(String(init?.body));
    return new Response(params.get("report_type") === "profile" ? `<nm_response>${profile}</nm_response>` : denyTransactions ? "<nm_response><error_response>Access denied</error_response></nm_response>" : "<nm_response></nm_response>");
  });
}
test("normal merchant key authenticates Query access without asserting the claimed Gateway ID", async () => {
  const verified = await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  assert.equal(verified.ownershipState,"credential_scoped");assert.equal(verified.identityMethod,"merchant_query_access");
  assert.equal(verified.claimedExternalAccountId,"123456");assert.match(verified.externalAccountId,/^provisional:nmi-key:[a-f0-9]{64}$/);
  assert.notEqual(verified.externalAccountId,"123456");assert.deepEqual(verified.unavailable,["fees","chargebacks"]);
});
test("identity is stable across claimed labels and allowed host aliases; environment and key remain distinct", async () => {
  const first=await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  const alias=await adapter().verify(JSON.stringify({securityKey:" synthetic-private ",baseUrl:"https://secure.nmi.com"}),"different_claim","live");
  assert.equal(alias.externalAccountId,first.externalAccountId);
  const runtime=await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),first.externalAccountId,"live");
  assert.equal(runtime.ownershipState,"credential_scoped");assert.equal(runtime.claimedExternalAccountId,undefined);
  assert.notEqual((await adapter().verify(JSON.stringify({securityKey:"different-key"}),"123456","live")).externalAccountId,first.externalAccountId);
  assert.notEqual((await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","sandbox")).externalAccountId,first.externalAccountId);
});
test("a provider-returned merchant mismatch never falls back to credential scope", async () => {
  await assert.rejects(adapter("<merchant><gateway_id>654321</gateway_id></merchant>").verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live"),/nmi_merchant_identity_mismatch/);
  const verified=await adapter("<merchant><gateway_id>123456</gateway_id></merchant>").verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  assert.equal(verified.ownershipState,"merchant_verified");
  const access=await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  const observed=await adapter("<merchant><gateway_id>123456</gateway_id></merchant>").verify(JSON.stringify({securityKey:"synthetic-private"}),access.externalAccountId,"live");
  assert.equal(observed.ownershipState,"credential_scoped");assert.equal(observed.observedExternalAccountId,"123456","observed identity is not an automatic binding promotion");
});
test("profile, transaction permissions, wrong key binding and malformed key fail closed", async () => {
  await assert.rejects(adapter("").verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live"),/nmi_profile_access_unavailable/);
  await assert.rejects(adapter(undefined,true).verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live"),/nmi_response_invalid/);
  await assert.rejects(adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),`provisional:nmi-key:${"a".repeat(64)}`,"live"),/nmi_access_binding_mismatch/);
  await assert.rejects(adapter().verify(JSON.stringify({securityKey:"   "}),"123456","live"),/nmi_credential_invalid/);
});
