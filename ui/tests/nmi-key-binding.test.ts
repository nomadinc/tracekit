import assert from "node:assert/strict";
import test from "node:test";
import { nmiKeyFingerprint } from "../lib/commerce/nmi-key-binding";

test("keyed duplicate guard normalizes only supported aliases and separates keys/environments/server keys", async()=>{
 const key=new Uint8Array(32).fill(3); const secret=JSON.stringify({securityKey:"synthetic-private"});
 const first=await nmiKeyFingerprint(secret,"live",key);
 assert.match(first,/^[a-f0-9]{64}$/);
 assert.equal(await nmiKeyFingerprint(JSON.stringify({securityKey:" synthetic-private ",baseUrl:"https://secure.nmi.com"}),"live",key),first);
 assert.notEqual(await nmiKeyFingerprint(secret,"sandbox",key),first);
 assert.notEqual(await nmiKeyFingerprint(secret,"live",new Uint8Array(32).fill(4)),first);
 assert.notEqual(await nmiKeyFingerprint(JSON.stringify({securityKey:"another-private"}),"live",key),first);
 await assert.rejects(nmiKeyFingerprint(JSON.stringify({securityKey:"synthetic-private",baseUrl:"https://off-host.example"}),"live",key),/nmi_credential_invalid/);
});

import { onboardPaymentProvider } from "../lib/commerce/payment-service";
import { nmiPaymentAdapter } from "../../api/src/connectors/payments/nmi-adapter.ts";
import type { TraceKitSessionContext } from "../lib/identity/persistent-types";
test("failed connectivity never reaches setup persistence", async()=>{
 const session={user:{id:"actor",status:"active"},externalWorkosUserId:"identity",activeAccount:{id:"account"},activeOrganization:{id:"org",accountId:"account"},availableOrganizations:[{id:"org",accountId:"account"}],membership:{id:"member",organizationId:"org",status:"active"},effectivePermissions:["connectors.manage","imports.manage"],accessibleBusinessContexts:[{id:"context",organizationId:"org"}],assurance:{impersonated:false}} as unknown as TraceKitSessionContext;
 let writes=0;
 await assert.rejects(onboardPaymentProvider(session,{provider:"nmi",assuranceMode:"credential_scoped",environment:"live",displayName:"Merchant",externalAccountId:"portal-claim",businessContextId:"context",importFrom:"2026-01-01",setupRequestId:"00000000-0000-4000-8000-000000000001",secret:JSON.stringify({securityKey:"synthetic"}),merchantOwnershipConfirmed:true},{request:async()=>{writes++;return[];},key:{id:"test",bytes:new Uint8Array(32)},adapters:{nmi:nmiPaymentAdapter(async()=>new Response("<nm_response><error_response>Denied</error_response></nm_response>"))}}),/nmi_response_invalid/);
 assert.equal(writes,0);
});
