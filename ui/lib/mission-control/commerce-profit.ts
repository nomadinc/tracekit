import { createHash } from 'node:crypto';
import { addAmounts } from '../../../shared/product-cost-profitability';
import { exactRatioPercent } from './financial-coverage';

export const profitInputs = ['observed_order_value','product_cogs','shipping_costs','merchant_fees','affiliate_commission_obligations','refund_amount','chargeback_amount'] as const;
export type ProfitInputs = Record<typeof profitInputs[number], string | null>;
export type ProfitScope = {
  organizationId: string;
  businessContextId: string | null;
  mode: string;
  platform: string;
  currency: string;
  from: string;
  to: string;
};
export type ProfitReceipt = {
  scope: ProfitScope;
  basis: 'gross_before_adjustments';
  provenanceSha256: string;
  cohortSha256: string;
  coverage: 'complete';
  principal: 'non_overlapping';
  feeBasis: 'actual' | 'estimated';
  inputs: Record<keyof ProfitInputs, string>;
  certifiedEmpty: Array<'chargeback_amount' | 'refund_amount'>;
};
export function qualifiedCommerceProfit(scope: ProfitScope, observed: ProfitInputs, receipts: readonly ProfitReceipt[], cohortSha256: string, empty: ReadonlySet<keyof ProfitInputs>) {
  const matching = receipts.filter(receipt => receipt?.scope &&
    (Object.keys(scope) as Array<keyof ProfitScope>).every(key => scope[key] === receipt.scope[key]));
  if (matching.length !== 1) return null;
  const [receipt] = matching;
  if (receipt.coverage !== 'complete' || receipt.basis !== 'gross_before_adjustments' ||
      receipt.cohortSha256 !== cohortSha256 || receipt.principal !== 'non_overlapping' || !/^[a-f0-9]{64}$/.test(receipt.provenanceSha256) ||
      !['actual', 'estimated'].includes(receipt.feeBasis) || !receipt.inputs || !Array.isArray(receipt.certifiedEmpty)) return null;
  const amounts: string[] = [];
  for (const key of profitInputs) {
    const input = receipt.inputs[key];
    if (typeof input !== 'string') return null;
    const expected = addAmounts([input]);
    if (expected === null || (expected.startsWith('-') && key !== 'chargeback_amount')) return null;
    const live = observed[key];
    if (live === null) {
      if (expected !== '0' || !(key === 'chargeback_amount' || key === 'refund_amount') ||
          !empty.has(key) || !receipt.certifiedEmpty.includes(key)) return null;
    } else if (addAmounts([live]) !== expected) return null;
    amounts.push(expected);
  }
  const [revenue, ...expenses] = amounts;
  const amount = addAmounts([revenue, ...expenses.map(value => value.startsWith('-') ? value.slice(1) : '-' + value)]);
  if (amount === null) return null;
  return {
    amount, margin: exactRatioPercent(amount, revenue),
    qualification: receipt.feeBasis === 'actual' ? 'reconciled_commerce_scope' as const : 'estimated' as const,
  };
}

export function commerceProfitDigest(groups: readonly (readonly unknown[][])[]): string {
  return createHash('sha256').update(JSON.stringify(groups.map(group => group.map(row => JSON.stringify(row)).sort()))).digest('hex');
}

/** Operator-reviewed evidence only, loaded from the private server release configuration. */
export function configuredCommerceProfitReceipts(raw: string | undefined, sha256: string | undefined): readonly ProfitReceipt[] {
  if (!raw || !sha256 || raw.length > 256_000 || createHash('sha256').update(raw).digest('hex') !== sha256) return [];
  try {
    const receipts: unknown = JSON.parse(raw);
    return Array.isArray(receipts) ? receipts : [];
  } catch {
    return [];
  }
}
