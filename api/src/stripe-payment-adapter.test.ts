import test from 'node:test';
import assert from 'node:assert/strict';
import { StripePaymentAdapter, stripeDecimalAmount } from './connectors/stripe/payment-adapter.ts';
import type { PaymentCursor, PaymentScope } from './connectors/payments/contracts.ts';
import type { BalanceTransaction, Source, Transport } from './connectors/stripe/offline-adapter.ts';
const scopes: PaymentScope[] = ['org_new', 'org_existing'].flatMap(organizationId => ['acct_first', 'acct_second'].map(externalAccountId => ({
  accountId: `tk-${organizationId}`, organizationId, connectionId: `connection-${organizationId}-${externalAccountId}`,
  providerAccountId: `provider-${organizationId}-${externalAccountId}`, businessContextId: 'context-overlap',
  externalAccountId, provider: 'stripe' as const, environment: 'sandbox' as const,
})));
const cursor: PaymentCursor = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T00:00:00.000Z', page: 1, after: null };
const created = Date.parse('2026-12-01T12:00:00Z') / 1000;
const payment = (patch: Partial<BalanceTransaction> = {}): BalanceTransaction => ({
  id: 'txn_overlap', object: 'balance_transaction', created, amount: 10000, fee: 320, net: 9680,
  currency: 'usd', type: 'charge', reporting_category: 'charge', source: 'ch_overlap', ...patch,
});
const charge: Source = { object: 'charge', id: 'ch_overlap', balance_transaction: 'txn_overlap', customer: 'cus_overlap' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function transport(scope: PaymentScope, rows: BalanceTransaction[], sources: Source[] = [charge], more = false): Transport {
  return async (url, init) => {
    assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error');
    const u = new URL(url); assert.equal(u.origin, 'https://api.stripe.com');
    if (u.pathname === '/v1/account') return json({ object: 'account', id: scope.externalAccountId });
    if (u.pathname === '/v1/balance_transactions') {
      if (u.searchParams.get('limit') === '1') return json({ object: 'list', data: [], has_more: false });
      assert.equal(u.searchParams.get('created[gte]'), String(Date.parse(cursor.from) / 1000));
      assert.equal(u.searchParams.get('created[lt]'), String(Date.parse(cursor.to) / 1000));
      return json({ object: 'list', data: rows, has_more: more });
    }
    const source = sources.find(source => u.pathname.endsWith(`/${source.id}`));
    if (source) return json(source);
    if (['/v1/charges', '/v1/refunds', '/v1/disputes'].includes(u.pathname)) return json({ object: 'list', data: [], has_more: false });
    throw Error('Unexpected request');
  };
}
test('shared adapter verifies identity and actual read permissions for empty eligible accounts', async () => {
  for (const scope of scopes) {
    const adapter = new StripePaymentAdapter({ transport: transport(scope, []) });
    const result = await adapter.verify('rk_test_fixture', scope.externalAccountId, 'sandbox');
    assert.equal(result.externalAccountId, scope.externalAccountId);
    assert.deepEqual(result.capabilities, ['fees', 'payments', 'refunds', 'chargebacks']);
    assert.deepEqual(result.unavailable, []);
  }
});
test('two isolated tenants and two accounts each produce compatible scoped evidence and immutable replay IDs', async () => {
  const hostKeys = new Set<string>();
  await Promise.all(scopes.map(async scope => {
    const adapter = new StripePaymentAdapter({ transport: transport(scope, [payment()]) });
    const first = await adapter.readPage(scope, 'rk_test_fixture', cursor);
    const replay = await adapter.readPage(scope, 'rk_test_fixture', cursor);
    assert.deepEqual(replay, first); assert.equal(first.next, null);
    assert.equal(first.observations.length, 2);
    const [principal, fee] = first.observations;
    assert.equal(principal.kind, 'payment'); assert.equal(principal.amount, '100.00');
    assert.equal(fee.kind, 'processor_fee'); assert.equal(fee.amount, '-3.20');
    assert.equal(principal.transactionId, 'ch_overlap'); assert.equal(principal.salesRevenue, false);
    for (const observation of first.observations) {
      assert.equal(observation.salesRevenue, false);
      hostKeys.add(JSON.stringify([scope.organizationId, scope.connectionId, scope.providerAccountId, observation.sourceEventId]));
    }
    const serialized = JSON.stringify(first); assert.ok(!serialized.includes('rk_test_fixture'));
  }));
  assert.equal(hostKeys.size, 8);
});
test('partial refunds, disputes and recovery carry exact shared ledger-compatible signed values', async () => {
  for (const scope of scopes) {
    const fixtures = [
      { row: payment({ id: 'txn_refund', source: 're_overlap', type: 'refund', reporting_category: 'refund', amount: -2500, fee: 0, net: -2500 }), source: { object: 'refund', id: 're_overlap', charge: 'ch_overlap', balance_transaction: 'txn_refund' }, kind: 'refund', amount: '-25.00', fee: null },
      { row: payment({ id: 'txn_dispute', source: 'dp_overlap', type: 'adjustment', reporting_category: 'dispute', amount: -10000, fee: 1500, net: -11500 }), source: { object: 'dispute', id: 'dp_overlap', charge: 'ch_overlap', balance_transactions: ['txn_dispute'] }, kind: 'chargeback', amount: '-100.00', fee: '-15.00' },
      { row: payment({ id: 'txn_recovery', source: 'dp_overlap', type: 'adjustment', reporting_category: 'dispute_reversal', amount: 10000, fee: -1500, net: 11500 }), source: { object: 'dispute', id: 'dp_overlap', charge: 'ch_overlap', balance_transactions: ['txn_recovery'] }, kind: 'chargeback_reversal', amount: '100.00', fee: '15.00' },
    ] as const;
    for (const fixture of fixtures) {
      const adapter = new StripePaymentAdapter({ transport: transport(scope, [fixture.row], [fixture.source as Source]) });
      const page = await adapter.readPage(scope, 'rk_test_fixture', cursor);
      assert.equal(page.observations[0].kind, fixture.kind); assert.equal(page.observations[0].amount, fixture.amount);
      assert.equal(page.observations[0].parentTransactionId, 'ch_overlap');
      assert.equal(page.observations[1]?.amount ?? null, fixture.fee);
    }
  }
});
test('currency decimal formatting is exact; unknown denominations never become assumed monetary values', async () => {
  assert.equal(stripeDecimalAmount(123, 'USD'), '1.23'); assert.equal(stripeDecimalAmount(-1, 'JPY'), '-1');
  assert.equal(stripeDecimalAmount(500, 'ISK'), '5.00'); assert.equal(stripeDecimalAmount(500, 'UGX'), '5.00');
  assert.equal(stripeDecimalAmount(123, 'KWD'), null); assert.equal(stripeDecimalAmount(123, 'ZZZ'), null);
  assert.equal(stripeDecimalAmount(Number.MAX_SAFE_INTEGER, 'USD'), '90071992547409.91');
  assert.throws(() => stripeDecimalAmount(1.2, 'USD'), /invalid_balance/);
  const scope = scopes[0];
  const adapter = new StripePaymentAdapter({ transport: transport(scope, [payment({ currency: 'kwd' })]) });
  const page = await adapter.readPage(scope, 'rk_test_fixture', cursor);
  assert.ok(page.observations.every(o => o.kind === 'unavailable' && o.amount === null && o.qualification === 'review_required'));
});
test('missing source, unsupported transfer and incomplete source relationship preserve raw evidence for review', async () => {
  const scope = scopes[0];
  for (const [row, sources] of [
    [payment({ source: 'py_unsupported' }), []],
    [payment({ type: 'transfer', reporting_category: 'transfer' }), [charge]],
    [payment(), [{ ...charge, balance_transaction: 'txn_different' }]],
  ] as Array<[BalanceTransaction, Source[]]>) {
    const page = await new StripePaymentAdapter({ transport: transport(scope, [row], sources) }).readPage(scope, 'rk_test_fixture', cursor);
    assert.ok(page.evidence); assert.ok(page.observations.every(o => o.qualification === 'review_required' && o.kind === 'unavailable'));
  }
});
test('permission denial becomes unavailable capability; auth/transient failures never masquerade as success', async () => {
  const scope = scopes[0], normal = transport(scope, []);
  const adapter = new StripePaymentAdapter({ transport: (url, init) => new URL(url).pathname === '/v1/disputes' ? Promise.resolve(json({ secret: 'do not expose' }, 403)) : normal(url, init) });
  const result = await adapter.verify('rk_test_fixture', scope.externalAccountId, 'sandbox');
  assert.deepEqual(result.unavailable, ['chargebacks']); assert.ok(!result.capabilities.includes('chargebacks'));
  for (const status of [401, 429, 503]) {
    const failed = new StripePaymentAdapter({ transport: async () => json({ secret: 'do not expose' }, status) });
    await assert.rejects(failed.verify('rk_test_fixture', scope.externalAccountId, 'sandbox'), error => error instanceof Error && !error.message.includes('do not expose'));
  }
});
test('foreign identity, wrong provider, missing scope and environment mismatch deny reads', async () => {
  const scope = scopes[0], adapter = new StripePaymentAdapter({ transport: transport(scope, []) });
  await assert.rejects(adapter.readPage({ ...scope, externalAccountId: 'acct_foreign' }, 'rk_test_fixture', cursor), /account_identity_mismatch/);
  await assert.rejects(adapter.readPage({ ...scope, provider: 'paypal' }, 'rk_test_fixture', cursor), /stripe_scope_required/);
  await assert.rejects(adapter.readPage({ ...scope, providerAccountId: '' }, 'rk_test_fixture', cursor), /stripe_scope_required/);
  await assert.rejects(adapter.readPage(scope, 'rk_live_fixture', cursor), /stripe_key_environment_mismatch/);
});
test('shared cursor pins window and advances page/after; invalid windows cannot make HTTP requests', async () => {
  const scope = scopes[0];
  const adapter = new StripePaymentAdapter({ transport: transport(scope, [payment()], [charge], true) });
  const page = await adapter.readPage(scope, 'rk_test_fixture', cursor);
  assert.deepEqual(page.next, { ...cursor, page: 2, after: 'txn_overlap' });
  const denied = new StripePaymentAdapter({ transport: async () => { throw Error('must not call'); } });
  for (const patch of [{ from: 'not-a-date' }, { to: cursor.from }, { page: -1 }]) {
    await assert.rejects(denied.readPage(scope, 'rk_test_fixture', { ...cursor, ...patch }), /invalid_window/);
  }
});

test('shared evidence callback retains fetched page before enrichment fails; retry preserves event identity', async () => {
  const scope = scopes[0], normal = transport(scope, [payment()]);
  const retained: unknown[] = [];
  const adapter = new StripePaymentAdapter({ transport: async (url, init) => new URL(url).pathname === '/v1/charges/ch_overlap' ? json({}, 503) : normal(url, init) });
  await assert.rejects(adapter.readPage(scope, 'rk_test_fixture', cursor, async evidence => { retained.push(evidence); }), /stripe_read_failed/);
  assert.equal(retained.length, 1);
  assert.equal((retained[0] as any).page.data[0].id, 'txn_overlap');
  const replay = await new StripePaymentAdapter({ transport: normal }).readPage(scope, 'rk_test_fixture', cursor, async evidence => { retained.push(evidence); });
  assert.equal(replay.observations[0].sourceEventId, 'stripe:acct_first:txn_overlap:principal');
  assert.equal(retained.length, 2);
});

test('failed shared evidence retention prevents source enrichment and checkpoint result', async () => {
  const scope = scopes[0], normal = transport(scope, [payment()]); let sourceCalls = 0;
  const adapter = new StripePaymentAdapter({ transport: async (url, init) => {
    if (new URL(url).pathname === '/v1/charges/ch_overlap') sourceCalls++;
    return normal(url, init);
  } });
  await assert.rejects(adapter.readPage(scope, 'rk_test_fixture', cursor, async () => { throw Error('evidence_unavailable'); }), /evidence_unavailable/);
  assert.equal(sourceCalls, 0);
});

test('malformed financial page is retained by the shared host before rejection', async () => {
  const scope = scopes[0], retained: unknown[] = [];
  const malformed = payment({ fee: undefined as any });
  const adapter = new StripePaymentAdapter({ transport: transport(scope, [malformed]) });
  await assert.rejects(adapter.readPage(scope, 'rk_test_fixture', cursor, async evidence => { retained.push(evidence); }), /invalid_balance_evidence/);
  assert.equal(retained.length, 1); assert.equal((retained[0] as any).page.data[0].id, 'txn_overlap');
});


test('fractional shared cursor timestamps preserve exact half-open Stripe second boundaries', async () => {
  const scope = scopes[0];
  const fractional = { ...cursor, from: '2026-12-01T12:00:00.100Z', to: '2026-12-01T13:00:00.100Z' };
  const beginning = Date.parse('2026-12-01T12:00:01Z') / 1000;
  const ending = Date.parse('2026-12-01T13:00:00Z') / 1000;
  const adapter = new StripePaymentAdapter({ transport: async url => {
    const u = new URL(url);
    if (u.pathname === '/v1/account') return json({ object: 'account', id: scope.externalAccountId });
    assert.equal(u.searchParams.get('created[gte]'), String(beginning));
    assert.equal(u.searchParams.get('created[lt]'), String(ending + 1));
    return json({ object: 'list', has_more: false, data: [payment({ id: 'txn_beginning', created: beginning, source: null }), payment({ id: 'txn_ending', created: ending, source: null })] });
  } });
  const page = await adapter.readPage(scope, 'rk_test_fixture', fractional);
  assert.equal(page.observations.length, 4); assert.equal(page.next, null);
  assert.deepEqual((page.evidence as any).window, { from: fractional.from, to: fractional.to });
});

test('a valid fractional window with no integer second completes without a fabricated provider page', async () => {
  const scope = scopes[0]; let requests = 0;
  const adapter = new StripePaymentAdapter({ transport: async url => {
    requests++; assert.equal(new URL(url).pathname, '/v1/account');
    return json({ object: 'account', id: scope.externalAccountId });
  } });
  const page = await adapter.readPage(scope, 'rk_test_fixture', { ...cursor, from: '2026-12-01T12:00:00.100Z', to: '2026-12-01T12:00:00.900Z' });
  assert.deepEqual(page.observations, []); assert.equal(page.next, null); assert.equal(requests, 1);
  assert.equal((page.evidence as any).emptyIntegerTimestampWindow, true);
});
