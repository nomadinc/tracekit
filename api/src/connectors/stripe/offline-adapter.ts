/** Offline candidate only. No routes, credentials, scheduler or database are wired here. */
export type Binding = Readonly<{
  organizationId: string; connectionId: string; accountId: string; businessContextId: string;
}>;
export type BalanceTransaction = {
  id: string; object: 'balance_transaction'; created: number; amount: number; fee: number; net: number;
  currency: string; type: string; reporting_category: string; source: string | { id: string } | null;
};
export type Source = {
  id: string; object: 'charge' | 'refund' | 'dispute'; charge?: string; customer?: string | null;
  payment_intent?: string | null; balance_transaction?: string | null;
  balance_transactions?: Array<string | { id: string }>;
};
export type Checkpoint = { scope: string; from: number; to: number; after: string | null; complete: boolean };
export type Observation = {
  key: string; binding: Binding; sourceId: string | null; chargeId: string | null;
  customerSourceKey: string | null; currency: string; amountMinor: number; feeMinor: number; netMinor: number;
  kind: 'payment' | 'refund' | 'chargeback' | 'chargeback_reversal' | 'unsupported';
  qualification: 'processor_evidence' | 'review_required'; salesRevenue: false;
  created: number; normalizationVersion: 'stripe-balance-v1';
};
export class StripeReadError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(code: string, retryable = false) { super(code); this.code = code; this.retryable = retryable; }
}
export function scopeKey(b: Binding): string {
  if ([b.organizationId, b.connectionId, b.accountId, b.businessContextId].some(v => typeof v !== 'string' || !v.trim())) {
    throw new StripeReadError('binding_required');
  }
  return JSON.stringify([b.organizationId, b.connectionId, b.accountId, b.businessContextId]);
}
const idOf = (value: string | { id: string } | null | undefined) => typeof value === 'string' ? value : value?.id || null;
function integer(value: number) { return Number.isSafeInteger(value); }
export function normalizeBalance(b: Binding, t: BalanceTransaction, source?: Source): Observation {
  const scope = scopeKey(b);
  if (!/^txn_[A-Za-z0-9_]+$/.test(t.id) || t.object !== 'balance_transaction' ||
      ![t.created, t.amount, t.fee, t.net].every(integer) || t.created < 0 ||
      !Number.isSafeInteger(t.amount - t.fee) || t.amount - t.fee !== t.net || !/^[a-z]{3}$/.test(t.currency)) {
    throw new StripeReadError('invalid_balance_evidence');
  }
  const sourceId = idOf(t.source);
  if (source && source.id !== sourceId) throw new StripeReadError('source_identity_conflict');
  if (source && (!['charge', 'refund', 'dispute'].includes(source.object) ||
      source.charge != null && !/^ch_[A-Za-z0-9_]+$/.test(source.charge) ||
      source.customer != null && !/^cus_[A-Za-z0-9_]+$/.test(source.customer))) {
    throw new StripeReadError('invalid_source_evidence');
  }
  const references = source?.object === 'dispute' ? source.balance_transactions?.map(idOf) : [source?.balance_transaction];
  const linked = !!source && !!references?.includes(t.id);
  let kind: Observation['kind'] = 'unsupported';
  if (linked && source?.object === 'charge' && ['charge', 'payment'].includes(t.type) && t.amount > 0 && t.reporting_category === 'charge') kind = 'payment';
  if (linked && source?.object === 'refund' && ['refund', 'payment_refund'].includes(t.type) && t.amount < 0 && t.reporting_category === 'refund') kind = 'refund';
  if (linked && source?.object === 'dispute' && t.reporting_category === 'dispute' && t.amount < 0) kind = 'chargeback';
  if (linked && source?.object === 'dispute' && t.reporting_category === 'dispute_reversal' && t.amount > 0) kind = 'chargeback_reversal';
  const chargeId = source?.object === 'charge' ? source.id : source?.charge || null;
  return {
    key: JSON.stringify([scope, 'balance_transaction', t.id]), binding: { ...b }, sourceId, chargeId,
    customerSourceKey: source?.object === 'charge' && source.customer
      ? JSON.stringify([b.organizationId, b.accountId, 'stripe_customer_id', source.customer]) : null,
    currency: t.currency.toUpperCase(), amountMinor: t.amount, feeMinor: t.fee, netMinor: t.net,
    kind, qualification: kind === 'unsupported' ? 'review_required' : 'processor_evidence',
    salesRevenue: false, created: t.created, normalizationVersion: 'stripe-balance-v1',
  };
}
/** Only persisted, authorized exact processor references qualify. No metadata/email/amount matching. */
export function reconcileOrder(observation: Observation, orders: Array<Binding & { orderId: string; stripeChargeId: string }>) {
  const matches = orders.filter(order => scopeKey(order) === scopeKey(observation.binding) &&
    observation.chargeId !== null && order.stripeChargeId === observation.chargeId);
  const ids = Array.from(new Set(matches.map(order => order.orderId)));
  return { state: ids.length === 1 ? 'exact' : ids.length ? 'ambiguous' : 'unmatched', orderId: ids.length === 1 ? ids[0] : null, salesRevenue: false };
}
export function initialCheckpoint(b: Binding, from: number, to: number): Checkpoint {
  if (!integer(from) || !integer(to) || from < 0 || to <= from) throw new StripeReadError('invalid_window');
  return { scope: scopeKey(b), from, to, after: null, complete: false };
}
export function incrementalCheckpoint(b: Binding, previous: Checkpoint, to: number, overlapSeconds: number): Checkpoint {
  if (previous.scope !== scopeKey(b) || !previous.complete || !integer(overlapSeconds) || overlapSeconds < 1) throw new StripeReadError('checkpoint_not_ready');
  return initialCheckpoint(b, Math.max(0, previous.to - overlapSeconds), to);
}
export type Transport = (url: string, init: RequestInit) => Promise<Response>;
/** Inject a synthetic transport for offline tests; host must supply an authorized server-side secret. */
export function stripeReader(key: string, transport: Transport, apiVersion: string) {
  if (!/^rk_(test|live)_[A-Za-z0-9]+$/.test(key)) throw new StripeReadError('restricted_key_required');
  if (!/^\d{4}-\d{2}-\d{2}\.[a-z]+$/.test(apiVersion)) throw new StripeReadError('api_version_required');
  async function get(path: string, query = new URLSearchParams()): Promise<any> {
    let response: Response;
    try {
      response = await transport(`https://api.stripe.com/v1/${path}?${query}`, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${key}`, 'Stripe-Version': apiVersion },
      });
    } catch { throw new StripeReadError('stripe_transport_unavailable', true); }
    if (!response.ok) {
      if (response.status === 401) throw new StripeReadError('rotate_or_reauthorize_key');
      if (response.status === 403) throw new StripeReadError('grant_required_read_permissions');
      throw new StripeReadError(response.status === 429 ? 'rate_limited' : 'stripe_read_failed', response.status === 429 || response.status >= 500);
    }
    try { return await response.json(); } catch { throw new StripeReadError('invalid_stripe_response'); }
  }
  return {
    async verifyAccount(expectedAccount: string) {
      const account = await get('account');
      if (account.object !== 'account' || !/^acct_[A-Za-z0-9_]+$/.test(account.id) || account.id !== expectedAccount) throw new StripeReadError('account_identity_mismatch');
      return { accountId: account.id as string, permissions: 'not_introspectable' as const };
    },
    async page(b: Binding, checkpoint: Checkpoint, limit = 100, retainRawPage?: (page: unknown) => Promise<void>) {
      if (checkpoint.scope !== scopeKey(b) || checkpoint.complete) throw new StripeReadError('checkpoint_scope_or_state');
      initialCheckpoint(b, checkpoint.from, checkpoint.to);
      if (checkpoint.after !== null && !/^txn_[A-Za-z0-9_]+$/.test(checkpoint.after)) throw new StripeReadError('invalid_cursor');
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new StripeReadError('invalid_page_size');
      const query = new URLSearchParams({ limit: String(limit), 'created[gte]': String(checkpoint.from), 'created[lt]': String(checkpoint.to), 'expand[]': 'data.source' });
      if (checkpoint.after) query.set('starting_after', checkpoint.after);
      const page = await get('balance_transactions', query);
      await retainRawPage?.(page);
      if (page?.object !== 'list' || !Array.isArray(page.data) || page.data.length > limit || typeof page.has_more !== 'boolean' || page.has_more && !page.data.length) throw new StripeReadError('invalid_stripe_page');
      for (const t of page.data) {
        normalizeBalance(b, t);
        if (t.created < checkpoint.from || t.created >= checkpoint.to || t.id === checkpoint.after) throw new StripeReadError('invalid_page_window_or_cursor');
      }
      return page as { data: BalanceTransaction[]; has_more: boolean };
    },
    async probe(resource: 'balance_transactions' | 'charges' | 'refunds' | 'disputes') {
      if (!['balance_transactions', 'charges', 'refunds', 'disputes'].includes(resource)) throw new StripeReadError('invalid_probe_resource');
      const page = await get(resource, new URLSearchParams({ limit: '1' }));
      if (page?.object !== 'list' || !Array.isArray(page.data) || page.data.length > 1 || typeof page.has_more !== 'boolean') throw new StripeReadError('invalid_stripe_page');
    },
    async source(id: string): Promise<Source | undefined> {
      const resource = id.startsWith('ch_') ? 'charges' : id.startsWith('re_') ? 'refunds' : (id.startsWith('du_') || id.startsWith('dp_')) ? 'disputes' : null;
      if (!resource) return undefined;
      if (!/^(ch|re|du|dp)_[A-Za-z0-9_]+$/.test(id)) throw new StripeReadError('invalid_source_id');
      const source = await get(`${resource}/${id}`);
      const expected = resource === 'charges' ? 'charge' : resource === 'refunds' ? 'refund' : 'dispute';
      if (source.id !== id || source.object !== expected) throw new StripeReadError('source_identity_conflict');
      return source;
    },
  };
}
export type Reader = ReturnType<typeof stripeReader>;
/** Persistence port is deliberately small: reuse the host evidence-first page lifecycle and durable leases.
 * commit MUST atomically upsert observations by key and CAS the expected checkpoint under a lease.
 * It must reject altered financial facts for an existing key; status snapshots belong in raw evidence.
 */
export interface OfflinePageStore {
  authorize(binding: Binding): Promise<void>;
  retain(binding: Binding, evidence: unknown): Promise<string>;
  commit(binding: Binding, expected: Checkpoint, next: Checkpoint, observations: Observation[], evidenceRef: string): Promise<void>;
}
export async function preparePage(b: Binding, checkpoint: Checkpoint, reader: Reader, store: OfflinePageStore) {
  await store.authorize(b);
  await reader.verifyAccount(b.accountId);
  const page = await reader.page(b, checkpoint);
  await store.retain(b, { page }); // Preserve a successfully fetched page even if source enrichment fails.
  const sources: Record<string, Source> = {};
  // Sequential and bounded to one page. Runtime owns per-account pacing and bounded retry/backoff.
  for (const t of page.data) {
    const id = idOf(t.source);
    if (id && !sources[id]) {
      const source = await reader.source(id);
      if (source) sources[id] = source;
    }
  }
  const evidenceRef = await store.retain(b, { page, sources });
  const observations = page.data.map(t => normalizeBalance(b, t, sources[idOf(t.source) || '']));
  const next: Checkpoint = { ...checkpoint, after: page.has_more ? page.data.at(-1)!.id : null, complete: !page.has_more };
  await store.commit(b, checkpoint, next, observations, evidenceRef);
  return { next, processed: observations.length, reviewRequired: observations.filter(o => o.qualification === 'review_required').length };
}
