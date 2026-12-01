import test from 'node:test';
import assert from 'node:assert/strict';
import { coversProfitWindow, sourceWindow, verifyPrincipalHistory, type SourceWindow, type PrincipalRow } from '../lib/mission-control/commerce-profit-coverage';

const t = (day:number) => `2026-11-${String(day).padStart(2,'0')}T00:00:00.000Z`;
const ms = (day:number) => Date.parse(t(day));
const source = {stream:'disputes' as const,connectionId:'connector',providerAccountId:'merchant'};
const batch = (from:number,to:number):SourceWindow => ({...source,currency:'USD',from:t(from),to:t(to),
  freshUntil:t(25),principalHistoryFrom:t(1)});

test('arbitrary intervals reuse overlapping completed coverage and advance as source batches arrive', () => {
  const batches = [batch(1,5),batch(4,9)];
  assert.equal(coversProfitWindow(batches,source,'USD',ms(2),ms(8),ms(10)),true);
  assert.equal(coversProfitWindow(batches,source,'USD',ms(2),ms(10),ms(10)),false);
  assert.equal(coversProfitWindow([...batches,batch(9,12)],source,'USD',ms(2),ms(10),ms(13)),true);
});

test('rejects gaps, stale or incompatible source, currency and principal history', () => {
  const batches = [batch(1,3),batch(4,9)];
  assert.equal(coversProfitWindow(batches,source,'USD',ms(2),ms(8),ms(10)),false);
  assert.equal(coversProfitWindow(batches,source,'USD',ms(4),ms(8),ms(25)),false);
  assert.equal(coversProfitWindow(batches,source,'GBP',ms(4),ms(8),ms(10)),false);
  assert.equal(coversProfitWindow(batches,{...source,providerAccountId:'other'},'USD',ms(4),ms(8),ms(10)),false);
  assert.equal(coversProfitWindow(batches,source,'USD',ms(4),ms(8),ms(10),ms(1)-1),false);
  assert.equal(coversProfitWindow([batch(1,2),batch(4,9)],source,'USD',ms(4),ms(8),ms(10),ms(1)),true);
  assert.equal(coversProfitWindow([],source,'USD',ms(4),ms(8),ms(10)),false);
});

test('only terminal successful runs and compatible positive completeness markers qualify', () => {
  const row = {status:'completed',records_failed:0,completed_at:t(10),connection_id:'connector',provider_account_id:'merchant',
    metadata:{financial_source_window_v1:{...batch(3,8),basis:'signed_dispute_principal',complete:true,
      terminalPaging:true,persistenceComplete:true,unresolvedWork:0}}};
  assert.equal(sourceWindow(row)?.stream,'disputes');
  assert.equal(sourceWindow({...row,status:'failed'}),null);
  assert.equal(sourceWindow({...row,records_failed:1}),null);
  for (const change of [{terminalPaging:false},{persistenceComplete:false},{unresolvedWork:1},
    {superseded:true},{invalidatedAt:t(10)}]) {
    assert.equal(sourceWindow({...row,metadata:{financial_source_window_v1:{...row.metadata.financial_source_window_v1,...change}}}),null);
  }
  assert.equal(sourceWindow({...row,metadata:{financial_source_window_v1:{...row.metadata.financial_source_window_v1,basis:'unknown'}}}),null);
});

const base = {canonical_order_id:'sale',connection_id:'conn',provider_account_id:'merchant',currency:'USD'};
const capture:PrincipalRow = {...base,kind:'capture',operation:'capture',amount:'100',occurred_at:'2025-05-01T01:00:00Z'};
const refund:PrincipalRow = {...base,kind:'refund',operation:'refund',parent:'capture',amount:'30',occurred_at:'2025-05-02T01:00:00Z'};
const dispute:PrincipalRow = {...base,kind:'dispute',operation:'case',parent:'capture',amount:'60',occurred_at:t(8)};
const reversal:PrincipalRow = {...base,kind:'reversal',operation:'reversal',parent:'case',amount:'20',occurred_at:t(9)};
test('allocates historical partial refund and linked dispute with reversal against capture', () => {
  assert.equal(verifyPrincipalHistory([capture,refund,dispute,reversal]),Date.parse(capture.occurred_at));
  assert.equal(verifyPrincipalHistory([capture,refund,{...dispute,amount:'75'},reversal]),null);
  assert.equal(verifyPrincipalHistory([capture,refund,dispute,{...reversal,amount:'65'}]),null);
  assert.equal(verifyPrincipalHistory([capture,refund,refund,dispute]),null);
  assert.equal(verifyPrincipalHistory([capture,refund,{...dispute,currency:'GBP'}]),null);
  assert.equal(verifyPrincipalHistory([capture,refund,reversal]),null);
});
