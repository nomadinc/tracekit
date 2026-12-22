import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scopeKey, initialCheckpoint, incrementalCheckpoint, normalizeBalance, reconcileOrder, stripeReader, preparePage, StripeReadError } from './connectors/stripe/offline-adapter.ts';
import type { Binding, BalanceTransaction, Source, Checkpoint, Observation, OfflinePageStore } from './connectors/stripe/offline-adapter.ts';
const bindings = ['new', 'existing'].flatMap(organizationId => ['acct_one', 'acct_two'].map(accountId => ({ organizationId, accountId, connectionId: `connection-${accountId}`, businessContextId: 'business' })));
const tx = (patch: Partial<BalanceTransaction> = {}): BalanceTransaction => ({ id: 'txn_shared', object: 'balance_transaction', created: 150, amount: 10000, fee: 321, net: 9679, currency: 'usd', type: 'charge', reporting_category: 'charge', source: 'ch_shared', ...patch });
const charge: Source = { id: 'ch_shared', object: 'charge', balance_transaction: 'txn_shared', customer: 'cus_shared' };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function fixture(b: Binding, transactions = [tx()], failCommit = false) {
  const observations = new Map<string, Observation>();
  const evidence: unknown[] = [];
  let checkpoint = initialCheckpoint(b, 100, 200);
  const reader = stripeReader('rk_test_synthetic', async (url, init) => {
    assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error');
    assert.equal(new URL(url).origin, 'https://api.stripe.com');
    const path = new URL(url).pathname;
    if (path === '/v1/account') return response({ object: 'account', id: b.accountId });
    if (path === '/v1/charges/ch_shared') return response(charge);
    if (path === '/v1/balance_transactions') return response({ object: 'list', has_more: false, data: transactions });
    throw Error('Unexpected request');
  }, '2026-12-16.endive');
  const store: OfflinePageStore = {
    async authorize(request) { assert.equal(scopeKey(request), scopeKey(b)); },
    async retain(request, raw) { assert.equal(scopeKey(request), scopeKey(b)); evidence.push(raw); return 'synthetic-evidence'; },
    async commit(request, expected, next, rows) {
      assert.equal(scopeKey(request), scopeKey(b));
      if (failCommit) { failCommit = false; throw Error('simulated persistence failure'); }
      assert.deepEqual(expected, checkpoint); // lease/CAS simulation, not a database proof
      for (const row of rows) {
        const prior = observations.get(row.key);
        if (prior) assert.deepEqual(prior, row);
      }
      rows.forEach(row => observations.set(row.key, row)); checkpoint = structuredClone(next);
    },
  };
  return { reader, store, observations, evidence, current: () => structuredClone(checkpoint), startIncremental(next: Checkpoint, fresh: BalanceTransaction[]) { checkpoint = next; transactions = fresh; } };
}
test('two organizations x two accounts: overlapping IDs, historical import, replay and incremental catch-up', async () => {
  const keys = new Set<string>();
  await Promise.all(bindings.map(async b => {
    const f = fixture(b, [tx(), tx()]);
    const first = await preparePage(b, f.current(), f.reader, f.store);
    assert.equal(first.processed, 2); assert.equal(f.observations.size, 1);
    const old = [...f.observations.values()][0]; keys.add(old.key);
    const next = incrementalCheckpoint(b, f.current(), 300, 100);
    assert.equal(next.from, 100);
    f.startIncremental(next, [tx(), tx({ id: 'txn_fresh', created: 250, source: null })]);
    await preparePage(b, f.current(), f.reader, f.store);
    assert.equal(f.observations.size, 2); assert.equal(f.current().complete, true);
    // Repeated completed historical delivery converges in a new synthetic durable run.
    const replay = fixture(b);
    await preparePage(b, replay.current(), replay.reader, replay.store);
    assert.deepEqual([...replay.observations.values()][0], old);
    assert.notEqual(old.customerSourceKey, normalizeBalance({ ...b, accountId: 'acct_other' }, tx(), charge).customerSourceKey);
  }));
  assert.equal(keys.size, 4);
});
test('failed commit leaves checkpoint unchanged and retry converges', async () => {
  const b = bindings[0], f = fixture(b, [tx()], true), before = f.current();
  await assert.rejects(preparePage(b, before, f.reader, f.store), /simulated/);
  assert.deepEqual(f.current(), before); assert.equal(f.observations.size, 0);
  await preparePage(b, before, f.reader, f.store);
  assert.equal(f.observations.size, 1); assert.equal(f.current().complete, true); assert.equal(f.evidence.length, 4);
});
test('foreign binding denied before provider or evidence access; wrong verified account denied', async () => {
  const b = bindings[0], f = fixture(b);
  await assert.rejects(preparePage(bindings[2], initialCheckpoint(bindings[2], 100, 200), f.reader, f.store));
  assert.equal(f.evidence.length, 0);
  await assert.rejects(f.reader.verifyAccount('acct_foreign'), /account_identity_mismatch/);
  await assert.rejects(f.reader.page(bindings[2], f.current()), /checkpoint_scope/);
});
test('partial refund, chargeback and reversal use balance evidence without assumed fees', () => {
  const b = bindings[0];
  const refund = normalizeBalance(b, tx({ amount: -2500, fee: 0, net: -2500, type: 'refund', reporting_category: 'refund', source: 're_shared' }), { id: 're_shared', object: 'refund', charge: 'ch_shared', balance_transaction: 'txn_shared' });
  assert.equal(refund.kind, 'refund'); assert.equal(refund.amountMinor, -2500); assert.equal(refund.feeMinor, 0);
  const source: Source = { id: 'du_shared', object: 'dispute', charge: 'ch_shared', balance_transactions: ['txn_shared'] };
  const debit = normalizeBalance(b, tx({ amount: -10000, fee: 1500, net: -11500, source: 'du_shared', type: 'adjustment', reporting_category: 'dispute' }), source);
  const credit = normalizeBalance(b, tx({ amount: 10000, fee: -1500, net: 11500, source: 'du_shared', type: 'adjustment', reporting_category: 'dispute_reversal' }), source);
  assert.equal(debit.kind, 'chargeback'); assert.equal(credit.kind, 'chargeback_reversal'); assert.equal(credit.feeMinor, -1500);
});
test('currency stays in integer minor units; unsupported or missing evidence stays review required', () => {
  for (const currency of ['usd', 'jpy', 'kwd', 'isk']) {
    const o = normalizeBalance(bindings[0], tx({ currency }), charge);
    assert.equal(o.amountMinor, 10000); assert.equal(o.currency, currency.toUpperCase());
  }
  assert.equal(normalizeBalance(bindings[0], tx()).qualification, 'review_required');
  assert.equal(normalizeBalance(bindings[0], tx({ type: 'transfer' }), charge).qualification, 'review_required');
  assert.throws(() => normalizeBalance(bindings[0], tx({ fee: undefined as any })), /invalid_balance/);
  assert.throws(() => normalizeBalance(bindings[0], tx({ net: 0 })), /invalid_balance/);
  assert.throws(() => normalizeBalance(bindings[0], tx(), { ...charge, id: 'ch_wrong' }), /source_identity/);
});
test('29Next exact reference reconciliation preserves commerce sales authority and denies foreign matches', () => {
  const b = bindings[0], o = normalizeBalance(b, tx(), charge);
  const order = { ...b, orderId: '29next-order', stripeChargeId: 'ch_shared' };
  assert.deepEqual(reconcileOrder(o, [order]), { state: 'exact', orderId: '29next-order', salesRevenue: false });
  assert.equal(reconcileOrder(o, [{ ...order, organizationId: 'foreign' }]).state, 'unmatched');
  assert.equal(reconcileOrder(o, [{ ...order, accountId: 'acct_foreign' }]).state, 'unmatched');
  assert.equal(reconcileOrder(o, [order, { ...order, orderId: 'conflicting-order' }]).state, 'ambiguous');
  assert.equal(o.salesRevenue, false);
});
test('restricted key prefix is required but does not claim permission introspection', async () => {
  assert.throws(() => stripeReader('sk_test_no', async () => response({}), '2026-12-16.endive'), /restricted_key/);
  for (const [status, code, retryable] of [[401, 'rotate_or_reauthorize_key', false], [403, 'grant_required_read_permissions', false], [429, 'rate_limited', true], [503, 'stripe_read_failed', true]] as const) {
    const reader = stripeReader('rk_test_synthetic', async () => response({ error: 'SECRET MUST NOT ESCAPE' }, status), '2026-12-16.endive');
    await assert.rejects(reader.verifyAccount('acct_one'), error => error instanceof StripeReadError && error.message === code && error.retryable === retryable);
  }
});
test('pagination pins a finite window and advances only after evidence and commit', async () => {
  const b = bindings[0], calls: string[] = [];
  const reader = stripeReader('rk_test_synthetic', async url => {
    calls.push(url); const u = new URL(url);
    if (u.pathname === '/v1/account') return response({ object: 'account', id: b.accountId });
    assert.equal(u.searchParams.get('created[gte]'), '100'); assert.equal(u.searchParams.get('created[lt]'), '200');
    return response({ object: 'list', data: [tx({ source: null, id: u.searchParams.has('starting_after') ? 'txn_second' : 'txn_first' })], has_more: !u.searchParams.has('starting_after') });
  }, '2026-12-16.endive');
  const f = fixture(b);
  const first = await preparePage(b, f.current(), reader, f.store);
  assert.equal(first.next.after, 'txn_first'); assert.equal(first.next.complete, false);
  await preparePage(b, f.current(), reader, f.store);
  assert.equal(f.current().complete, true); assert.equal(f.observations.size, 2);
  assert.ok(calls.some(url => url.includes('starting_after=txn_first')));
});

test('evidence failure blocks commit; paused or unbound host denies all ingestion', async () => {
  const b = bindings[0], f = fixture(b), before = f.current();
  const blocked = { ...f.store, async authorize() { throw Error('paused_or_binding_missing'); } };
  await assert.rejects(preparePage(b, before, f.reader, blocked), /paused_or_binding_missing/);
  assert.equal(f.evidence.length, 0);
  const broken = { ...f.store, async retain() { throw Error('evidence_unavailable'); } };
  await assert.rejects(preparePage(b, before, f.reader, broken), /evidence_unavailable/);
  assert.deepEqual(f.current(), before); assert.equal(f.observations.size, 0);
});
test('malformed pages and repeated cursor fail closed', async () => {
  const b = bindings[0];
  for (const page of [{ object: 'list', data: [], has_more: true }, { object: 'list', data: [tx({ created: 500 })], has_more: false }, { object: 'list', data: [tx()], has_more: false }]) {
    const reader = stripeReader('rk_test_synthetic', async () => response(page), '2026-12-16.endive');
    await assert.rejects(reader.page(b, { ...initialCheckpoint(b, 100, 200), after: 'txn_shared' }));
  }
});
test('representative synthetic workload: 4 isolated bindings, 1000 records each, bounded pages', async () => {
  await Promise.all(bindings.map(async b => {
    const f = fixture(b);
    const reader = stripeReader('rk_test_synthetic', async url => {
      const u = new URL(url);
      if (u.pathname === '/v1/account') return response({ id: b.accountId, object: 'account' });
      const cursor = u.searchParams.get('starting_after');
      const start = cursor ? Number(cursor.replace('txn_', '')) + 1 : 0;
      return response({ object: 'list', data: Array.from({ length: 100 }, (_, i) => tx({ id: `txn_${start + i}`, source: null })), has_more: start < 900 });
    }, '2026-12-16.endive');
    for (let i = 0; i < 10; i++) await preparePage(b, f.current(), reader, f.store);
    assert.equal(f.observations.size, 1000); assert.equal(f.current().complete, true);
  }));
});

test('Stripe dispute source retrieval accepts dp and du identities; never guesses unknown sources', async () => {
  const requested: string[] = [];
  const reader = stripeReader('rk_test_synthetic', async url => {
    requested.push(url); const id = new URL(url).pathname.split('/').at(-1)!;
    return response({ id, object: 'dispute', charge: 'ch_shared', balance_transactions: ['txn_shared'] });
  }, '2026-12-16.endive');
  for (const id of ['dp_shared', 'du_shared']) {
    const source = await reader.source(id);
    assert.equal(source?.object, 'dispute'); assert.ok(requested.at(-1)?.includes(`/disputes/${id}`));
  }
  assert.equal(await reader.source('py_unsupported'), undefined); assert.equal(requested.length, 2);
  await assert.rejects(reader.source('dp_../../refunds'), /invalid_source_id/);
});

test('invalid associated references fail closed before financial qualification', () => {
  assert.throws(() => normalizeBalance(bindings[0], tx(), { ...charge, customer: 'cus_shared/foreign' }), /invalid_source_evidence/);
  const dispute: Source = { id: 'dp_shared', object: 'dispute', charge: 'foreign', balance_transactions: ['txn_shared'] };
  assert.throws(() => normalizeBalance(bindings[0], tx({ source: dispute.id }), dispute), /invalid_source_evidence/);
});
