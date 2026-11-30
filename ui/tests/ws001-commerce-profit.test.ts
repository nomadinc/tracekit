import assert from 'node:assert/strict';
import test from 'node:test';
import { configuredCommerceProfitReceipts, commerceProfitDigest, qualifiedCommerceProfit, type ProfitReceipt } from '../lib/mission-control/commerce-profit';
import { createHash } from 'node:crypto';

const scope = {organizationId:'org',businessContextId:'context',mode:'business_context',platform:'all',currency:'USD',
  from:'2026-10-30T00:00:00.000Z',to:'2026-11-29T00:00:00.000Z'};
const cohort = commerceProfitDigest([[['order','source']]]);
const inputs = {observed_order_value:'150',product_cogs:'50.00',shipping_costs:'10',merchant_fees:'5',
  affiliate_commission_obligations:'7',refund_amount:'3',chargeback_amount:'-1'};
const receipt: ProfitReceipt = {scope,basis:'gross_before_adjustments',coverage:'complete',principal:'non_overlapping',
  provenanceSha256:'a'.repeat(64),cohortSha256:cohort,feeBasis:'actual',inputs,certifiedEmpty:[]};
const empty = new Set<'chargeback_amount'>();
test('computes exact profit after obligations and signed net principal, without cash settlement', () => {
  assert.deepEqual(qualifiedCommerceProfit(scope,inputs,[receipt],cohort,empty),
    {amount:'76',margin:'50.666667',qualification:'reconciled_commerce_scope'});
});
test('receipt cannot be reused across period, currency, tenant, context, platform or changed cohort', () => {
  for (const key of ['organizationId','businessContextId','from','to','platform','currency'] as const)
    assert.equal(qualifiedCommerceProfit({...scope,[key]:'other'},inputs,[receipt],cohort,empty),null);
  assert.equal(qualifiedCommerceProfit(scope,inputs,[receipt],'different',empty),null);
  assert.equal(qualifiedCommerceProfit(scope,inputs,[receipt,receipt],cohort,empty),null);
});
test('missing costs and fees stay unavailable and certified empty principal requires absence proof', () => {
  for (const key of ['product_cogs','shipping_costs','merchant_fees'] as const)
    assert.equal(qualifiedCommerceProfit(scope,{...inputs,[key]:null},[receipt],cohort,empty),null);
  const zero: ProfitReceipt = {...receipt, inputs:{...inputs,chargeback_amount:'0'},certifiedEmpty:['chargeback_amount']};
  const noChargeback = {...inputs,chargeback_amount:null};
  assert.equal(qualifiedCommerceProfit(scope,noChargeback,[zero],cohort,empty),null);
  assert.equal(qualifiedCommerceProfit(scope,noChargeback,[zero],cohort,new Set(['chargeback_amount'] as const))?.amount,'75');
});
test('incompatible gross basis and overlapping refund/dispute evidence fail closed', () => {
  for (const bad of [{...receipt,basis:'net_sales'},{...receipt,principal:'unknown'},{...receipt,coverage:'partial'}])
    assert.equal(qualifiedCommerceProfit(scope,inputs,[bad as ProfitReceipt],cohort,empty),null);
});
test('zero sales have no margin and positive sales can have negative margins', () => {
  for (const [revenue, amount, margin] of [['0','-74',null],['10','-64','-640.000000']] as const) {
    const facts = {...inputs,observed_order_value:revenue};
    assert.deepEqual(qualifiedCommerceProfit(scope,facts,[{...receipt,inputs:facts}],cohort,empty),
      {amount,margin,qualification:'reconciled_commerce_scope'});
  }
});
test('private receipt configuration rejects mutated bytes', () => {
  const raw = JSON.stringify([receipt]);
  const digest = createHash('sha256').update(raw).digest('hex');
  assert.deepEqual(configuredCommerceProfitReceipts(raw,digest),[receipt]);
  assert.deepEqual(configuredCommerceProfitReceipts(raw+' ',digest),[]);
});
