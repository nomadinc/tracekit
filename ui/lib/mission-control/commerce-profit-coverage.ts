import { createHash } from 'node:crypto';
import type { ProfitScope } from './commerce-profit';

export const coverageType = 'commerce_profit_source_closure_v1';
export type CoverageBatch = Omit<ProfitScope, 'from' | 'to'> & {
  from: string;
  to: string;
  freshUntil: string;
  cohortSha256: string;
  provenanceSha256: string;
  evidenceId: string;
  basis: 'gross_before_adjustments';
  streams: string[];
};
const streams = ['sales','product_cogs','shipping','processing_fees','affiliate_obligations','refunds','disputes'];
const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const timestamp = (value: unknown): value is string => typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function completeProfitCoverage(scope: ProfitScope, batches: readonly CoverageBatch[], now: number,
  digest: (from: number, to: number) => string): boolean {
  const matches = batches.filter(batch => batch.organizationId === scope.organizationId &&
    batch.businessContextId === scope.businessContextId && batch.mode === scope.mode &&
    batch.platform === scope.platform && batch.currency === scope.currency &&
    batch.from < scope.to && batch.to > scope.from).sort((a,b) => a.from.localeCompare(b.from));
  let next = scope.from;
  for (const batch of matches) {
    if (batch.from !== next || batch.to > scope.to || batch.to <= batch.from || Date.parse(batch.freshUntil) <= now ||
        batch.cohortSha256 !== digest(Date.parse(batch.from),Date.parse(batch.to))) return false;
    next = batch.to;
  }
  return next === scope.to && matches.length > 0;
}

type Manifest = Omit<CoverageBatch,'evidenceId'|'provenanceSha256'>;
export function readCoverageBatch(bytes: Uint8Array, expectedHash: string, organizationId: string,
  evidenceId: string): CoverageBatch | null {
  if (bytes.byteLength > 64_000 || !hash(expectedHash) ||
      createHash('sha256').update(bytes).digest('hex') !== expectedHash) return null;
  try {
    const row = JSON.parse(new TextDecoder().decode(bytes)) as Manifest;
    if (row.organizationId !== organizationId || row.basis !== 'gross_before_adjustments' ||
        !timestamp(row.from) || !timestamp(row.to) || !timestamp(row.freshUntil) || row.from >= row.to ||
        row.to >= row.freshUntil || !hash(row.cohortSha256) ||
        !Array.isArray(row.streams) || row.streams.length !== streams.length ||
        !streams.every(stream => row.streams.includes(stream))) return null;
    return {...row,evidenceId,provenanceSha256:expectedHash};
  } catch { return null; }
}

type Refund = {canonical_order_id: string; provider_refund_id: string};
type Dispute = {canonical_order_id: string; source_event_id: string; ledger_type: string; parent_transaction_id?: string | null};
/** Distinct sales prove disjoint principal. Shared-sale principal needs a stronger
 * capture allocation proof, so hold it. Accept reversals only with a linked dispute. */
export function disjointProfitPrincipal(refunds: readonly Refund[], disputes: readonly Dispute[], lineage: readonly Dispute[]) {
  const refundSales = new Set(refunds.map(row => row.canonical_order_id));
  const refundOperations = new Set(refunds.map(row => row.provider_refund_id));
  return disputes.every(row => !refundSales.has(row.canonical_order_id) && !refundOperations.has(row.source_event_id) &&
    (row.ledger_type !== 'chargeback_reversal' || !!row.parent_transaction_id &&
      lineage.filter(parent => parent.ledger_type === 'chargeback' && parent.canonical_order_id === row.canonical_order_id &&
        parent.source_event_id === row.parent_transaction_id).length === 1));
}
