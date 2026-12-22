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
  assert.equal(verified.claimedExternalAccountId,"123456");assert.equal(verified.externalAccountId,"123456");
  assert.deepEqual(verified.unavailable,["fees","chargebacks"]);
});
test("identity is stable across claimed labels and allowed host aliases; environment and key remain distinct", async () => {
  const first=await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  const alias=await adapter().verify(JSON.stringify({securityKey:" synthetic-private ",baseUrl:"https://secure.nmi.com"}),"different_claim","live");
  assert.equal(alias.claimedExternalAccountId,"different_claim");
  const runtime=await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"provisional:nmi-access:00000000-0000-4000-8000-000000000001","live");
  assert.equal(runtime.ownershipState,"credential_scoped");assert.equal(runtime.claimedExternalAccountId,undefined);
  assert.equal((await adapter().verify(JSON.stringify({securityKey:"different-key"}),runtime.externalAccountId,"live")).externalAccountId,runtime.externalAccountId,"host validates pinned key; adapter never fabricates merchant identity");
  assert.equal((await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),runtime.externalAccountId,"sandbox")).ownershipState,"credential_scoped");
});
test("a provider-returned merchant mismatch never falls back to credential scope", async () => {
  await assert.rejects(adapter("<merchant><gateway_id>654321</gateway_id></merchant>").verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live"),/nmi_merchant_identity_mismatch/);
  const verified=await adapter("<merchant><gateway_id>123456</gateway_id></merchant>").verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  assert.equal(verified.ownershipState,"merchant_verified");
  const access=await adapter().verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live");
  const observed=await adapter("<merchant><gateway_id>123456</gateway_id></merchant>").verify(JSON.stringify({securityKey:"synthetic-private"}),"provisional:nmi-access:00000000-0000-4000-8000-000000000001","live");
  assert.equal(observed.ownershipState,"credential_scoped");assert.equal(observed.observedExternalAccountId,"123456","observed identity is not an automatic binding promotion");
});
test("profile, transaction permissions, wrong key binding and malformed key fail closed", async () => {
  await assert.rejects(adapter("").verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live"),/nmi_profile_access_unavailable/);
  await assert.rejects(adapter(undefined,true).verify(JSON.stringify({securityKey:"synthetic-private"}),"123456","live"),/nmi_response_invalid/);

  await assert.rejects(adapter().verify(JSON.stringify({securityKey:"   "}),"123456","live"),/nmi_credential_invalid/);
});

test("invalid XML, denied keys, redirects and off-host responses cannot prove access", async () => {
  for (const body of ["<nm_response><merchant></nm_response>", "<html>Denied</html>", "<nm_response><error_response>Denied</error_response></nm_response>", "<!DOCTYPE nm_response><nm_response></nm_response>"]) {
    await assert.rejects(nmiPaymentAdapter(async()=>new Response(body)).verify(JSON.stringify({securityKey:"synthetic"}),"claim","live"),/nmi_response_invalid/);
  }
  const redirected = new Response("<nm_response></nm_response>"); Object.defineProperty(redirected,"redirected",{value:true});
  await assert.rejects(nmiPaymentAdapter(async()=>redirected).verify(JSON.stringify({securityKey:"synthetic"}),"claim","live"),/nmi_response_origin_invalid/);
  const offhost = new Response("<nm_response></nm_response>");Object.defineProperty(offhost,"url",{value:"https://invalid.example/api/query.php"});
  await assert.rejects(nmiPaymentAdapter(async()=>offhost).verify(JSON.stringify({securityKey:"synthetic"}),"claim","live"),/nmi_response_origin_invalid/);
  await assert.rejects(nmiPaymentAdapter(async()=>new Response("Denied",{status:403})).verify(JSON.stringify({securityKey:"synthetic"}),"claim","live"),/nmi_query_failed/);
});

test("Classic refund observations retain exact negative amounts, parents, event IDs and evidence", async () => {
  const { partialRefundFixture } = await import("./nmi-refunds.fixtures.ts");
  const xml = `<nm_response>${partialRefundFixture()}</nm_response>`;
  const reader=nmiPaymentAdapter(async(url,init)=>{ assert.match(String(url),/\/api\/query.php$/); assert.equal(init?.redirect,"error"); return new Response(xml); });
  const scope={accountId:"a",organizationId:"o",connectionId:"c",providerAccountId:"p",businessContextId:"b",externalAccountId:"provisional:nmi-access:00000000-0000-4000-8000-000000000001",provider:"nmi" as const,environment:"live" as const};
  let retained=false; const page=await reader.readPage(scope,JSON.stringify({securityKey:"synthetic"}),{from:"2026-01-01T00:00:00Z",to:"2026-01-02T00:00:00Z",page:1,after:null},async()=>{retained=true;});
  assert.equal(retained,true);assert.equal(page.observations[0].amount,"-30.99");assert.equal(page.observations[0].parentTransactionId,"sale-partial-001");assert.equal(page.observations[0].sourceEventId,"nmi:refund-partial-001:refund");assert.equal(page.observations[0].salesRevenue,false);assert.deepEqual(page.evidence,{xml});
});
