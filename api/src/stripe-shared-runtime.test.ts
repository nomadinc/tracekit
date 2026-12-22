import test from 'node:test';
import assert from 'node:assert/strict';
import { StripePaymentAdapter } from './connectors/stripe/payment-adapter.ts';
import { runPaymentSchedule } from './connectors/payments/runtime.ts';
import type { PaymentLease, PaymentRuntimeHost } from './connectors/payments/runtime.ts';
import type { PaymentObservation, PaymentScope } from './connectors/payments/contracts.ts';
const scopes: PaymentScope[] = ['new-org', 'existing-org'].flatMap(organizationId => ['acct_alpha', 'acct_beta'].map(externalAccountId => ({
  accountId: `tk-${organizationId}`, organizationId, externalAccountId, provider: 'stripe' as const, environment: 'sandbox' as const,
  connectionId: `connection-${organizationId}-${externalAccountId}`, providerAccountId: `provider-${organizationId}-${externalAccountId}`, businessContextId: 'context-overlap',
})));
/** Isolated lease/secret/evidence/atomic-commit fixture only. Production host/RPC acceptance is separate. */
function fixture(scope: PaymentScope) {
  const retained: unknown[] = [], facts = new Map<string, PaymentObservation>();
  let failCommit = false, failSource = false, blocked = false, credentialReads = 0, commits = 0, failures = 0;
  let lease: PaymentLease = {
    scope, scheduleId: `schedule-${scope.connectionId}`, runId: 'run-first', leaseOwner: 'fixture-worker', credentialId: 'credential-version',
    cursor: { from: '2026-12-01T00:00:00.000Z', to: '2026-12-01T13:00:00.000Z', page: 1, after: null },
  };
  let rows = [{ id: 'txn_overlap', object: 'balance_transaction', created: Date.parse('2026-12-01T12:00:00Z') / 1000,
    amount: 10000, fee: 320, net: 9680, currency: 'usd', type: 'charge', reporting_category: 'charge', source: 'ch_overlap' }];
  const adapter = new StripePaymentAdapter({ transport: async (url, init) => {
    assert.equal(init.method, 'GET'); const u = new URL(url);
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    if (u.pathname === '/v1/account') return json({ object: 'account', id: scope.externalAccountId });
    if (['/v1/charges', '/v1/refunds', '/v1/disputes'].includes(u.pathname) || u.searchParams.get('limit') === '1') return json({ object: 'list', data: [], has_more: false });
    if (u.pathname === '/v1/balance_transactions') return json({ object: 'list', data: rows, has_more: false });
    if (u.pathname.startsWith('/v1/charges/ch_')) {
      if (failSource) return json({}, 503);
      const id = u.pathname.split('/').at(-1);
      return json({ object: 'charge', id, balance_transaction: id === 'ch_overlap' ? 'txn_overlap' : 'txn_fresh', customer: 'cus_overlap' });
    }
    throw Error('unexpected request');
  } });
  const host: PaymentRuntimeHost = {
    async claim(scheduleId) { return !blocked && scheduleId === lease.scheduleId ? structuredClone(lease) : null; },
    async credential(request) { assert.deepEqual(request.scope, scope); credentialReads++; return 'rk_test_fixture'; },
    async retain(request, raw) { assert.deepEqual(request.scope, scope); retained.push(raw); return { storageReference: `evidence-${retained.length}`, payloadHash: 'synthetic-hash', byteSize: 1 }; },
    async commit(request, page) {
      assert.deepEqual(request.scope, scope); assert.deepEqual(request.cursor, lease.cursor);
      if (failCommit) { failCommit = false; throw Error('fixture_commit_unavailable'); }
      const candidate = new Map(facts);
      for (const observation of page.observations) {
        const key = JSON.stringify([scope.organizationId, scope.connectionId, scope.providerAccountId, observation.sourceEventId]);
        if (candidate.has(key)) assert.deepEqual(candidate.get(key), observation);
        candidate.set(key, observation);
      }
      for (const [key, observation] of candidate) facts.set(key, observation);
      commits++;
    },
    async fail(request) { assert.deepEqual(request.scope, scope); failures++; },
  };
  return { adapter, host, facts, retained,
    schedule: () => lease.scheduleId, counts: () => ({ credentialReads, commits, failures }),
    failCommit: () => { failCommit = true; }, failSource: (value: boolean) => { failSource = value; }, block: () => { blocked = true; },
    freshWindow: () => {
      lease = { ...lease, runId: 'run-fresh', cursor: { ...lease.cursor, from: '2026-12-01T12:00:00.000Z', to: '2026-12-01T14:00:00.000Z' } };
      rows = [...rows, { ...rows[0], id: 'txn_fresh', source: 'ch_fresh', created: Date.parse('2026-12-01T13:30:00Z') / 1000 }];
    },
  };
}
test('actual shared runtime accepts Stripe across two organizations and multiple merchant accounts', async () => {
  const keys = new Set<string>();
  await Promise.all(scopes.map(async scope => {
    const f = fixture(scope);
    assert.equal((await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host)).state, 'completed');
    assert.equal(f.facts.size, 2); assert.equal(f.retained.length, 2); // raw page, then full evidence
    await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host);
    assert.equal(f.facts.size, 2); // replay converges
    f.freshWindow();
    await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host);
    assert.equal(f.facts.size, 4);
    for (const [key, fact] of f.facts) { keys.add(key); assert.equal(fact.salesRevenue, false); }
  }));
  assert.equal(keys.size, 16);
});
test('shared runtime leaves failed page uncommitted and recovers with identical financial identities', async () => {
  const f = fixture(scopes[0]); f.failCommit();
  const result = await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host);
  assert.equal(result.state, 'failed'); assert.equal(f.facts.size, 0); assert.equal(f.counts().commits, 0);
  assert.equal((await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host)).state, 'completed');
  assert.equal(f.facts.size, 2); assert.equal(f.counts().failures, 1);
});
test('shared runtime retains raw Stripe evidence on source failure and recovers without duplicates', async () => {
  const f = fixture(scopes[0]); f.failSource(true);
  assert.equal((await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host)).state, 'failed');
  assert.equal(f.retained.length, 1); assert.equal(f.facts.size, 0);
  f.failSource(false);
  assert.equal((await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host)).state, 'completed');
  assert.equal(f.facts.size, 2);
});
test('unclaimed paused or foreign schedule never reads credentials or contacts Stripe', async () => {
  const f = fixture(scopes[0]);
  assert.equal((await runPaymentSchedule('foreign-schedule', { stripe: f.adapter }, f.host)).state, 'not_claimed');
  f.block();
  assert.equal((await runPaymentSchedule(f.schedule(), { stripe: f.adapter }, f.host)).state, 'not_claimed');
  assert.equal(f.counts().credentialReads, 0); assert.equal(f.retained.length, 0); assert.equal(f.facts.size, 0);
});
