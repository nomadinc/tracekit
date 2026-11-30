import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { completeProfitCoverage, disjointProfitPrincipal, readCoverageBatch, type CoverageBatch } from '../lib/mission-control/commerce-profit-coverage';

const t = (day: number) => `2026-11-${String(day).padStart(2,'0')}T00:00:00.000Z`;
const scope = {organizationId:'org',businessContextId:'ctx',mode:'business_context',platform:'all',currency:'USD',from:t(1),to:t(3)};
const now = Date.parse(t(5));
const batch = (from:number,to:number):CoverageBatch => ({...scope,from:t(from),to:t(to),freshUntil:t(20),
  evidenceId:`batch-${from}`,cohortSha256:'a'.repeat(64),provenanceSha256:'b'.repeat(64),basis:'gross_before_adjustments',
  streams:['sales','product_cogs','shipping','processing_fees','affiliate_obligations','refunds','disputes']});
const digest = () => 'a'.repeat(64);
test('reuses adjacent source batches as report bounds move', () => {
  const batches = [batch(1,2),batch(2,3),batch(3,4)];
  assert.equal(completeProfitCoverage(scope,batches,now,digest),true);
  assert.equal(completeProfitCoverage({...scope,from:t(2),to:t(4)},batches,now,digest),true);
  assert.equal(completeProfitCoverage({...scope,to:t(5)},batches,now,digest),false);
  assert.equal(completeProfitCoverage({...scope,from:t(3),to:t(4)},batches,now,digest),true);
});
test('fails closed on changed operation cohort, gaps, conflicting revisions, stale evidence and foreign scope', () => {
  const batches = [batch(1,2),batch(2,3)];
  assert.equal(completeProfitCoverage(scope,batches,now,()=>'c'.repeat(64)),false);
  assert.equal(completeProfitCoverage(scope,[batches[0]],now,digest),false);
  assert.equal(completeProfitCoverage(scope,[...batches,batch(1,3)],now,digest),false);
  assert.equal(completeProfitCoverage(scope,batches,Date.parse(t(20)),digest),false);
  for (const key of ['organizationId','businessContextId','platform','currency'] as const)
    assert.equal(completeProfitCoverage({...scope,[key]:'foreign'},batches,now,digest),false);
});
test('binds complete stream closure to exact retained bytes and tenant', () => {
  for (const item of [batch(1,2),{...batch(1,2),streams:['sales']}]) {
    const bytes = Buffer.from(JSON.stringify(item));
    const hash = createHash('sha256').update(bytes).digest('hex');
    assert.equal(!!readCoverageBatch(bytes,hash,'org','proof'),item.streams.length===7);
    assert.equal(readCoverageBatch(bytes,hash,'foreign','proof'),null);
    assert.equal(readCoverageBatch(bytes,'0'.repeat(64),'org','proof'),null);
  }
});
test('matches principal identities and demands a linked dispute for reversals', () => {
  const refunds = [{canonical_order_id:'sale-a',provider_refund_id:'refund'}];
  const dispute = {canonical_order_id:'sale-b',source_event_id:'case',ledger_type:'chargeback'};
  const reversal = {...dispute,source_event_id:'reversal',ledger_type:'chargeback_reversal',parent_transaction_id:'case'};
  assert.equal(disjointProfitPrincipal(refunds,[dispute,reversal],[dispute]),true);
  assert.equal(disjointProfitPrincipal(refunds,[reversal],[]),false);
  assert.equal(disjointProfitPrincipal(refunds,[{...dispute,canonical_order_id:'sale-a'}],[dispute]),false);
  assert.equal(disjointProfitPrincipal(refunds,[{...dispute,source_event_id:'refund'}],[dispute]),false);
});
