import test from "node:test";
import assert from "node:assert/strict";
import { projectOrderCommerce } from "./order-commerce-projection.ts";
import { compactOrder } from "./customer-explorer.ts";

test("Next29 lines and provider observations retain exact allowed facts without leaking private fields", () => {
 const value=projectOrderCommerce({currency:"USD",affiliate_id:"affiliate",raw_json:{lines:[{product_title:"Synthetic product",quantity:2,sku:"SKU",currency:"USD",price_incl_tax:"10.123456789",unit_cost:"PRIVATE_COST",metadata:{secret:"PRIVATE"}}],transactions:[{type:"sale",amount:"20.246913578",currency:"USD",status:"complete",date_created:"2026-12-22T00:00:00Z",payment_details:{card:"PRIVATE_CARD"},auth_code:"PRIVATE_AUTH"}],attribution:{utm_campaign:"Campaign",utm_source:"Source",gclid:"PRIVATE_CLICK"},billing_address:{email:"PRIVATE_EMAIL"}}});
 assert.equal(value.products.length,1);assert.equal(value.products[0].name,"Synthetic product");assert.equal(value.products[0].price_incl_tax,"10.123456789");assert.equal(value.payment_observations[0].amount,"20.246913578");
 assert.equal(value.reported_attribution.campaign,"Campaign");assert.match(value.reported_attribution.provenance,/separate/);
 assert.doesNotMatch(JSON.stringify(value),/PRIVATE|unit_cost|gclid|payment_details|billing_address|auth_code/);
 assert.equal(value.tax_amount,null);assert.equal(value.shipping_amount,null);
});
test("missing, unsupported and nonmonetary values stay unavailable; bounds are explicit",()=>{
 const empty=projectOrderCommerce({raw_json:{lines:[{quantity:null,price_incl_tax:""}]}});
 assert.equal(empty.products[0].quantity,null);assert.equal(empty.products[0].price_incl_tax,null);
 const many=projectOrderCommerce({raw_json:{line_items:Array.from({length:101},()=>({title:"Product"})),transactions:Array.from({length:101},()=>({amount:{private:1}}))}});
 assert.equal(many.products.length,100);assert.equal(many.products_has_more,true);assert.equal(many.payment_observations_has_more,true);assert.equal(many.payment_observations[0].amount,null);
});
test("customer detail compact projection includes the supported lines and excludes raw payload",()=>{
 const value=compactOrder({organization_id:"tenant",workspace_id:"context",business_context_id:"context",platform_order_id:"next29:123",order_id:"123",order_ts:"2026-12-22T05:00:00Z",raw_json:{lines:[{product_title:"Product",quantity:1}],metadata:{secret:"PRIVATE"}}});
 assert.equal(value.products[0].name,"Product");assert.equal(value.created_at,"2026-12-22T05:00:00Z");assert.doesNotMatch(JSON.stringify(value),/raw_json|PRIVATE/);
});

test("reported provider affiliate survives missing canonical mapping without becoming attribution",()=>{
 const r=projectOrderCommerce({raw_json:{attribution:{affiliate:"reported-affiliate"}}});
 assert.equal(r.reported_attribution.affiliate,"reported-affiliate");assert.match(r.reported_attribution.provenance,/separate/);assert.equal(r.reported_attribution.offer,null);
});

test("Shopify GraphQL product and payment observations use the same bounded projection without sales recognition",()=>{
 const r=projectOrderCommerce({platform:"shopify",currency:"CAD",raw_json:{lineItems:{nodes:[{title:"Shopify product",quantity:3,variant:{sku:"SKU"},originalUnitPriceSet:{shopMoney:{amount:"9.99",currencyCode:"CAD"}}}]},transactions:[{kind:"SALE",status:"SUCCESS",createdAt:"2026-12-22T00:00:00Z",amountSet:{shopMoney:{amount:"29.97",currencyCode:"CAD"}},paymentDetails:{private:"PRIVATE"}}]}});
 assert.equal(r.products[0].name,"Shopify product");assert.equal(r.products[0].sku,"SKU");assert.equal(r.products[0].unit_price,"9.99");assert.equal(r.products[0].price_incl_tax,null);assert.equal(r.payment_observations[0].amount,"29.97");assert.equal(r.payment_observations[0].currency,"CAD");assert.doesNotMatch(JSON.stringify(r),/PRIVATE|profit|salesRevenue/);
});
