import test from "node:test";
import assert from "node:assert/strict";
import { commerceRecord, commerceTimestamp } from "../lib/reporting/commerce-record";
import { projectCoreCustomerRead } from "../lib/identity/core-read-projection";
import { projectOrderCommerce } from "../../api/src/order-commerce-projection.ts";

test("authorized commerce details survive absent Journey/profit and financial denials remove every amount",()=>{
 const order={platform_order_id:"next29:1",order_id:"1",order_ts:"2026-12-22T05:00:00Z",platform:"next29",gross_amount:"12.50",currency:"USD",...projectOrderCommerce({currency:"USD",raw_json:{lines:[{product_title:"Product",quantity:1,price_incl_tax:"12.50"}],transactions:[{type:"sale",amount:"12.50",currency:"USD"}]}})};
 for(const permissions of [[],["financials.view"],["orders.view_financials"],["financials.view","orders.view_financials"]]){
  const allowed=permissions.length===2;const projected=projectCoreCustomerRead(order,{effectivePermissions:permissions} as any);
  const record=commerceRecord(projected);assert.equal(record.products[0].name,"Product");assert.equal(record.products[0].quantity,1);
  assert.equal(record.amount,allowed?"12.50":null);assert.equal(record.products[0].price_incl_tax,allowed?"12.50":null);assert.equal(record.payments[0].amount,allowed?"12.50":null);
 }
});
test("timestamps retain the actual order instant, with an explicit display timezone",()=>{
 const record=commerceRecord({order_ts:"2026-12-22T05:00:00Z",created_at:"2026-12-23T00:00:00Z"});
 assert.equal(record.timestamp,"2026-12-22T05:00:00Z");assert.doesNotMatch(commerceTimestamp(record.timestamp),/unavailable/);assert.equal(commerceTimestamp(null),"Timestamp unavailable");
});
