import type {
  PaymentCapability, PaymentCursor, PaymentObservation, PaymentPage,
  PaymentProviderAdapter, PaymentScope, PaymentVerification,
} from '../payments/contracts.ts';
import { initialCheckpoint, normalizeBalance, StripeReadError, stripeReader } from './offline-adapter.ts';
import type { BalanceTransaction, Binding, Source, Transport } from './offline-adapter.ts';

export const STRIPE_API_VERSION = '2026-12-16.endive';
// Qualified initial reporting denominations. Others retain evidence with UNKNOWN amount,
// rather than silently assuming two decimals. Expand only against documented Stripe semantics.
const MINOR_DIGITS: Readonly<Record<string, number>> = {
  USD: 2, EUR: 2, GBP: 2, CAD: 2, AUD: 2, NZD: 2, CHF: 2, SEK: 2, NOK: 2, DKK: 2,
  PLN: 2, CZK: 2, HKD: 2, SGD: 2, MXN: 2, BRL: 2, ZAR: 2, INR: 2,
  JPY: 0, KRW: 0, ISK: 2, UGX: 2, HUF: 2, TWD: 2,
};
export function stripeDecimalAmount(minor: number, currency: string): string | null {
  if (!Number.isSafeInteger(minor)) throw new StripeReadError('invalid_balance_evidence');
  const digits = MINOR_DIGITS[currency.toUpperCase()];
  if (digits === undefined) return null;
  const absolute = String(minor < 0 ? -minor : minor);
  const sign = minor < 0 ? '-' : '';
  if (!digits) return `${sign}${absolute}`;
  const padded = absolute.padStart(digits + 1, '0');
  return `${sign}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}
function binding(scope: PaymentScope): Binding {
  if (scope.provider !== 'stripe' || !['live', 'sandbox'].includes(scope.environment) ||
      [scope.accountId, scope.organizationId, scope.connectionId, scope.providerAccountId,
        scope.businessContextId, scope.externalAccountId].some(v => typeof v !== 'string' || !v.trim()) ||
      !/^acct_[A-Za-z0-9_]+$/.test(scope.externalAccountId)) throw new StripeReadError('stripe_scope_required');
  // Legacy offline helper's accountId means Stripe account, never TraceKit account.
  return { organizationId: scope.organizationId, connectionId: scope.connectionId,
    businessContextId: scope.businessContextId, accountId: scope.externalAccountId };
}
function validateEnvironment(secret: string, environment: PaymentScope['environment']) {
  const prefix = environment === 'live' ? 'rk_live_' : environment === 'sandbox' ? 'rk_test_' : null;
  if (!prefix || !secret.startsWith(prefix)) throw new StripeReadError('stripe_key_environment_mismatch');
}
function window(scope: PaymentScope, cursor: PaymentCursor) {
  if (!cursor || !Number.isSafeInteger(cursor.page) || cursor.page < 1 || cursor.page > 100000 ||
      typeof cursor.from !== 'string' || typeof cursor.to !== 'string') throw new StripeReadError('invalid_window');
  const preciseFrom = Date.parse(cursor.from) / 1000, preciseTo = Date.parse(cursor.to) / 1000;
  if (!Number.isFinite(preciseFrom) || !Number.isFinite(preciseTo) || preciseFrom < 0 ||
      preciseTo <= preciseFrom || preciseTo - preciseFrom > 86400 ||
      cursor.after !== null && (typeof cursor.after !== 'string' || !/^txn_[A-Za-z0-9_]+$/.test(cursor.after))) {
    throw new StripeReadError('invalid_window');
  }
  // Stripe created values are integer seconds. ceil on BOTH bounds represents exactly
  // the same [from,to) set of integer timestamps, without dropping the final second.
  const from = Math.ceil(preciseFrom), to = Math.ceil(preciseTo);
  if (from === to) return null;
  const checkpoint = initialCheckpoint(binding(scope), from, to);
  return { ...checkpoint, after: cursor.after };
}
const sourceId = (t: BalanceTransaction) => typeof t.source === 'string' ? t.source : t.source?.id || null;

/** Stripe-only adapter. Shared payments host owns authorization, credentials, evidence,
 * atomic persistence/deduplication, leases/checkpoints, scheduling, reports and health.
 * No database, queue, onboarding route or credential store exists in this adapter.
 */
export class StripePaymentAdapter implements PaymentProviderAdapter {
  private readonly transport: Transport;
  private readonly apiVersion: string;
  private readonly pageSize: number;
  constructor(options: { transport?: Transport; apiVersion?: string; pageSize?: number } = {}) {
    this.transport = options.transport || fetch;
    this.apiVersion = options.apiVersion || STRIPE_API_VERSION;
    this.pageSize = options.pageSize ?? 25;
    if (!Number.isInteger(this.pageSize) || this.pageSize < 1 || this.pageSize > 50) throw new StripeReadError('invalid_page_size');
  }
  async verify(secret: string, expectedExternalAccountId: string, environment: PaymentScope['environment']): Promise<PaymentVerification> {
    validateEnvironment(secret, environment);
    const reader = stripeReader(secret, this.transport, this.apiVersion);
    await reader.verifyAccount(expectedExternalAccountId);
    // Balance evidence is required. Empty pages prove read access, never financial completeness.
    await reader.probe('balance_transactions');
    const capabilities: PaymentCapability[] = ['fees'];
    const unavailable: PaymentCapability[] = [];
    for (const [resource, capability] of [['charges', 'payments'], ['refunds', 'refunds'], ['disputes', 'chargebacks']] as const) {
      try { await reader.probe(resource); capabilities.push(capability); }
      catch (error) {
        if (!(error instanceof StripeReadError) || error.code !== 'grant_required_read_permissions') throw error;
        unavailable.push(capability);
      }
    }
    return { externalAccountId: expectedExternalAccountId, capabilities, unavailable };
  }
  async readPage(scope: PaymentScope, secret: string, cursor: PaymentCursor, retainEvidence?: (evidence: unknown) => Promise<void>): Promise<PaymentPage> {
    const b = binding(scope), checkpoint = window(scope, cursor);
    validateEnvironment(secret, scope.environment);
    const reader = stripeReader(secret, this.transport, this.apiVersion);
    await reader.verifyAccount(scope.externalAccountId);
    if (!checkpoint) return { observations: [], next: null, evidence: { provider: 'stripe',
      externalAccountId: scope.externalAccountId, window: { from: cursor.from, to: cursor.to },
      apiVersion: this.apiVersion, emptyIntegerTimestampWindow: true } };
    // Retain even malformed provider pages before any validation/enrichment can fail.
    const page = await reader.page(b, checkpoint, this.pageSize, async rawPage => {
      await retainEvidence?.({ provider: 'stripe', externalAccountId: scope.externalAccountId,
        apiVersion: this.apiVersion, window: { from: cursor.from, to: cursor.to }, page: rawPage });
    });
    const sources: Record<string, Source> = {};
    const unavailableSources: Array<{ sourceId: string; code: string }> = [];
    for (const transaction of page.data) {
      const id = sourceId(transaction);
      if (!id || sources[id] || unavailableSources.some(item => item.sourceId === id)) continue;
      try {
        const source = await reader.source(id);
        if (source) sources[id] = source;
        else unavailableSources.push({ sourceId: id, code: 'unsupported_stripe_source' });
      } catch (error) {
        if (!(error instanceof StripeReadError) || error.code !== 'grant_required_read_permissions') throw error;
        unavailableSources.push({ sourceId: id, code: error.code });
      }
    }
    const observations: PaymentObservation[] = [];
    for (const transaction of page.data) {
      const source = sources[sourceId(transaction) || ''];
      const normalized = normalizeBalance(b, transaction, source);
      const amount = stripeDecimalAmount(transaction.amount, normalized.currency);
      const fee = stripeDecimalAmount(-transaction.fee, normalized.currency);
      const qualified = normalized.qualification === 'processor_evidence' && amount !== null && fee !== null;
      const common = {
        // The balance page already supplies the immutable source reference, even
        // when source-resource permission is denied. Hydration cannot rename it.
        transactionId: sourceId(transaction) || transaction.id,
        parentTransactionId: normalized.kind === 'payment' ? null : normalized.chargeId,
        currency: normalized.currency, occurredAt: new Date(transaction.created * 1000).toISOString(),
        salesRevenue: false as const,
        raw: { balanceTransaction: transaction, source: source || null, normalizationVersion: normalized.normalizationVersion },
      };
      observations.push({
        ...common, sourceEventId: `stripe:${scope.externalAccountId}:${transaction.id}:principal`,
        kind: qualified && normalized.kind !== 'unsupported' ? normalized.kind : 'unavailable',
        amount, qualification: qualified ? 'processor_evidence' : 'review_required',
      });
      if (transaction.fee !== 0) observations.push({
        ...common, parentTransactionId: normalized.chargeId,
        sourceEventId: `stripe:${scope.externalAccountId}:${transaction.id}:fee`,
        kind: qualified ? 'processor_fee' : 'unavailable', amount: fee,
        qualification: qualified ? 'processor_evidence' : 'review_required',
      });
    }
    return {
      observations,
      evidence: { provider: 'stripe', externalAccountId: scope.externalAccountId, apiVersion: this.apiVersion,
        window: { from: cursor.from, to: cursor.to }, page, sources, unavailableSources },
      next: page.has_more ? { ...cursor, page: cursor.page + 1, after: page.data.at(-1)!.id } : null,
    };
  }
}
