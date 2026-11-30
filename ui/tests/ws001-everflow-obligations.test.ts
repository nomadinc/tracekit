import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { everflowObligations } from '../lib/mission-control/everflow-obligations';
import { addAmounts } from '../../shared/product-cost-profitability';

const diagnostic = JSON.parse(readFileSync(new URL('./ws001-everflow-diagnostic.json', import.meta.url), 'utf8'));
const event = (i:number) => ({source_identity:'identity-'+i, conversion_id:'conversion-'+i,
  connection_id:'ef', provider_account_id:'merchant', payload_hash:'a'.repeat(64), evidence_id:'evidence-'+i,
  transaction_id:'transaction-'+i, order_id:'order-'+i, offer_id:'offer', status:'approved',
  payout:'60', currency:'USD', conversion_at:'2026-11-01T00:00:00Z'});
const order = (i:number, campaign:string) => ({provider_order_id:'order-'+i, canonical_order_id:'canonical-'+i,
  evidence_id:'order-evidence', source_mapping_id:'mapping', platform:'next29', currency:'USD',
  raw_json:{metadata:{nc_campaign_id:campaign},attribution:{metadata:{everflow_transaction_id:'transaction-'+i}}}});
const noMirrors = new Set<string>();
const total = (rows: ReturnType<typeof everflowObligations>) => addAmounts(rows.map(row => row.amount));

test('retained diagnostic reconciles old mappings to scoped Everflow obligations', () => {
  const events = diagnostic.map((r:any,i:number) => ({...event(i),payout:r.payout,conversion_at:r.at}));
  const orders = diagnostic.flatMap((r:any,i:number) => r.origin ? [order(i,r.origin)] : []);
  const all = everflowObligations(events,orders,'all',true,noMirrors);
  const next = everflowObligations(events,orders,'next29',true,noMirrors);
  assert.equal(all.length,38);
  assert.equal(total(all),'-2280');
  assert.equal(next.length,35);
  assert.equal(total(next),'-2100');
  assert.equal(total(all.filter(r=>!r.attributed)),'-180');
  assert.equal(diagnostic.filter((r:any)=>r.mapping==='shopify' && r.origin).length,20);
  assert.equal(everflowObligations(events,orders,'shopify',true,noMirrors).length,0);
  assert.equal(everflowObligations(events,orders,'all',false,noMirrors).length,35);
});
test('distinct conversion events and approved credits survive while rejected and duplicate observations do not', () => {
  const baseline = event(1);
  const credit = {...baseline, source_identity:'adjustment', payout:'-3'};
  const rejected = {...baseline, source_identity:'rejected', status:'rejected'};
  const euro = {...baseline, source_identity:'euro', currency:'EUR', payout:'8'};
  const result = everflowObligations([baseline,baseline,credit,rejected,euro],[order(1,'2266')],'all',true,noMirrors);
  assert.deepEqual(result.map(r=>[r.amount,r.currency,r.attributed]),[['-60','USD',true],['3','USD',true],['-8','EUR',false]]);
  assert.throws(()=>everflowObligations([baseline,{...baseline,payout:'90'}],[],'all',true,noMirrors),/Contradictory/);
});
test('an exact Shopify-only provider order and transaction qualify independently', () => {
  const shopify = {...order(1,'unused'), platform:'shopify', provider_order_id:'gid://shopify/Order/123'};
  const source = {...event(1),order_id:shopify.provider_order_id};
  assert.equal(total(everflowObligations([source],[shopify],'shopify',false,noMirrors)),'-60');
  assert.equal(everflowObligations([{...source,transaction_id:'different'}],[shopify],'shopify',false,noMirrors).length,0);
});
