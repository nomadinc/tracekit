import { addAmounts } from '../../../shared/product-cost-profitability';

export type ProfitStream = 'sales' | 'processing_fees' | 'affiliate_obligations' | 'refunds' | 'disputes';
export type SourceWindow = {
  stream: ProfitStream;
  connectionId: string;
  providerAccountId: string;
  currency: string;
  from: string;
  to: string;
  freshUntil: string;
  principalHistoryFrom?: string;
};
export type StreamSource = Pick<SourceWindow,'stream'|'connectionId'|'providerAccountId'>;

const validTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
export const sourceWindow = (row: Record<string, any>): SourceWindow | null => {
  const marker = row.metadata?.financial_source_window_v1;
  const bases: Record<ProfitStream, string> = {sales:'gross_before_adjustments',processing_fees:'reconciled_actual',
    affiliate_obligations:'approved_accrual',refunds:'recognized_refund_principal',disputes:'signed_dispute_principal'};
  if (row.status !== 'completed' || (row.records_failed !== 0 && row.records_failed !== '0') || !validTime(row.completed_at) ||
      !marker || !Object.hasOwn(bases,marker.stream) || marker.basis !== bases[marker.stream as ProfitStream] ||
      marker.complete !== true || !validTime(marker.from) || !validTime(marker.to) || !validTime(marker.freshUntil) ||
      marker.terminalPaging !== true || marker.persistenceComplete !== true || marker.unresolvedWork !== 0 ||
      marker.superseded === true || marker.invalidatedAt != null ||
      Date.parse(marker.from) >= Date.parse(marker.to) || Date.parse(marker.to) > Date.parse(row.completed_at) ||
      Date.parse(marker.freshUntil) <= Date.parse(row.completed_at) ||
      !['USD','GBP','EUR'].includes(marker.currency)) return null;
  return {stream:marker.stream,connectionId:row.connection_id,providerAccountId:row.provider_account_id,
    currency:marker.currency,from:marker.from,to:marker.to,freshUntil:marker.freshUntil,
    principalHistoryFrom:validTime(marker.principalHistoryFrom) ? marker.principalHistoryFrom : undefined};
};

export function coversProfitWindow(windows: readonly SourceWindow[], source: StreamSource, currency: string,
  from: number, to: number, now: number, principalFrom?: number) {
  const bounded = windows.filter(window => window.stream === source.stream && window.currency === currency &&
    window.connectionId === source.connectionId && window.providerAccountId === source.providerAccountId &&
    Date.parse(window.freshUntil) > now && Date.parse(window.to) > from && Date.parse(window.from) < to &&
    (principalFrom === undefined || window.principalHistoryFrom !== undefined &&
      Date.parse(window.principalHistoryFrom) <= principalFrom));
  let covered = from;
  for (const window of bounded.sort((a,b) => Date.parse(a.from) - Date.parse(b.from))) {
    if (Date.parse(window.from) > covered) return false;
    covered = Math.max(covered,Date.parse(window.to));
    if (covered >= to) return true;
  }
  return false;
}

export type PrincipalRow = {
  canonical_order_id: string; connection_id: string; provider_account_id: string; currency: string;
  occurred_at: string; amount: string; operation: string; parent?: string | null;
  kind: 'capture' | 'refund' | 'dispute' | 'reversal';
};
const negate = (value: string) => value.startsWith('-') ? value.slice(1) : '-' + value;

export function verifyPrincipalHistory(rows: readonly PrincipalRow[]): number | null {
  const keyed = new Map<string,PrincipalRow>();
  const key = (row: PrincipalRow, operation = row.operation) =>
    JSON.stringify([row.canonical_order_id,row.connection_id,row.provider_account_id,row.currency,operation]);
  for (const row of rows) {
    if (!row.operation || !validTime(row.occurred_at) || addAmounts([row.amount]) === null ||
        addAmounts([row.amount])!.startsWith('-') || keyed.has(key(row))) return null;
    keyed.set(key(row),row);
  }
  // Source timestamps must establish the order of adjustments on a capture.
  // A reversal sharing a timestamp with its parent is rejected below.
  let oldest = Infinity;
  const balances = new Map<string,string>();
  for (const row of [...rows].sort((a,b) => Date.parse(a.occurred_at)-Date.parse(b.occurred_at))) {
    if (row.kind === 'capture') continue;
    if (!row.parent) return null;
    const parent = keyed.get(key(row,row.parent));
    if (!parent || Date.parse(parent.occurred_at) >= Date.parse(row.occurred_at)) return null;
    const capture = row.kind === 'reversal' && parent.kind === 'dispute' && parent.parent ?
      keyed.get(key(row,parent.parent)) : row.kind !== 'reversal' ? parent : undefined;
    if (!capture || capture.kind !== 'capture' || Date.parse(capture.occurred_at) >= Date.parse(parent.occurred_at) && parent !== capture)
      return null;
    oldest = Math.min(oldest,Date.parse(capture.occurred_at));
    const captureKey = key(capture);
    if (row.kind === 'reversal') {
      const disputeKey = key(parent);
      const remaining = addAmounts([balances.get(disputeKey) ?? '0',negate(row.amount)]);
      if (remaining === null || remaining.startsWith('-')) return null;
      balances.set(disputeKey,remaining);
    } else if (row.kind === 'dispute') balances.set(key(row),row.amount);
    const remaining = addAmounts([balances.get(captureKey) ?? capture.amount,
      row.kind === 'reversal' ? row.amount : negate(row.amount)]);
    if (remaining === null || remaining.startsWith('-')) return null;
    balances.set(captureKey,remaining);
  }
  return oldest;
}
