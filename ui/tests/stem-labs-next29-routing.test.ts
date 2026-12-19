import test from "node:test";
import assert from "node:assert/strict";
import { persistNext29Order, type FinancialRequest } from "../lib/commerce/next29-financial-persistence";
import { stemLabsSalesPolicy as policy } from "../lib/commerce/stem-labs-sales-policy";

const order = {
  platform:"next29", account_id:policy.accountId, organization_id:policy.organizationId,
  workspace_id:policy.organizationId, connection_id:policy.connectionId,
  provider_account_id:policy.providerAccountId, provider_order_id:"order-1",
  canonical_order_id:"00000000-0000-4000-8000-000000000001",
  source_mapping_id:"00000000-0000-4000-8000-000000000002",
  evidence_id:"00000000-0000-4000-8000-000000000003",
  raw_json:{id:"order-1", campaign_id:"campaign-1", offer_id:"offer-1", parent_id:"parent-1"},
};

function fixture(existing?:Record<string,unknown>, active = true) {
  const writes:Record<string,unknown>[] = [];
  const request:FinancialRequest = async (path,init) => {
    const params = new URLSearchParams(path.split("?")[1]);
    const exact = () => Object.fromEntries([...params].filter(([,v])=>v.startsWith("eq.")).map(([k,v])=>[k,v.slice(3)]));
    if (path.startsWith("commerce_source_mappings?")) return [exact()];
    if (path.startsWith("tracekit_business_contexts?")) return active ? [exact()] : [];
    if (!init?.method) return existing ? [existing] : [];
    const body = JSON.parse(String(init.body));
    writes.push(body);
    return [{id:1,...existing,...body}];
  };
  return {request,writes};
}

test("scoped new order is assigned and raw route identifiers are preserved",async()=>{
  const f = fixture();
  await persistNext29Order(f.request,order);
  assert.equal(f.writes[0].business_context_id,policy.businessContextId);
  assert.deepEqual(f.writes[0].raw_json,order.raw_json);
});

test("replays preserve NULL and previously assigned contexts",async()=>{
  for (const business_context_id of [null,policy.businessContextId,"other-context"]) {
    const f = fixture({id:1,...order,platform_order_id:"legacy-key",business_context_id});
    await persistNext29Order(f.request,order);
    assert.equal(Object.hasOwn(f.writes[0],"business_context_id"),false);
  }
});

test("tests and other provider accounts receive no default; missing active context fails closed",async()=>{
  for (const body of [
    {...order,raw_json:{is_test:true}},
    {...order,raw_json:{is_test:"true"}},
    {...order,raw_json:{test:"true"}},
    {...order,provider_account_id:"00000000-0000-4000-8000-000000000004"},
    {...order,account_id:"00000000-0000-4000-8000-000000000005"},
  ]) {
    const f = fixture(undefined,false);
    await persistNext29Order(f.request,body);
    assert.equal(Object.hasOwn(f.writes[0],"business_context_id"),false);
  }
  const f = fixture(undefined,false);
  await assert.rejects(persistNext29Order(f.request,order));
  await assert.rejects(persistNext29Order(f.request,{...order,business_context_id:"injected"}));
  assert.equal(f.writes.length,0);
});
