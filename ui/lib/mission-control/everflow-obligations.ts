type Row = Record<string, any>;

const text = (value: unknown) => typeof value === 'string' && value.trim() === value && value.length ? value : null;
const campaign = (value: unknown) => Number.isSafeInteger(value) ? String(value) : text(value);

export function everflowObligations(
  events: Row[],
  orders: Row[],
  platform: 'all' | 'next29' | 'shopify',
  portfolio: boolean,
  shopifyMirrorCanonicals: ReadonlySet<string>,
) {
  const identities = new Map<string, string>();
  const byOrder = new Map<string, Row[]>();
  for (const order of orders) {
    const raw = order.raw_json ?? order.raw;
    if (!order.evidence_id || !order.source_mapping_id || !order.canonical_order_id ||
        raw?.is_test === true || raw?.test === true || !text(order.provider_order_id)) continue;
    const key = JSON.stringify([order.provider_order_id, raw?.attribution?.metadata?.everflow_transaction_id ?? order.everflow_transaction_id, order.currency]);
    const matches = byOrder.get(key) ?? [];
    matches.push(order);
    byOrder.set(key, matches);
  }

  const obligations: { amount: string; currency: string; occurred_at: string; attributed: boolean }[] = [];
  for (const event of events) {
    if (!text(event.source_identity) || !text(event.evidence_id) || !/^[0-9a-f]{64}$/i.test(event.payload_hash ?? '')) continue;
    const key = JSON.stringify([event.connection_id, event.provider_account_id, event.source_identity]);
    const snapshot = JSON.stringify([event.payload_hash, event.status, event.payout, event.currency, event.conversion_at,
      event.offer_id, event.order_id, event.transaction_id, event.conversion_id, event.evidence_id]);
    if (identities.has(key)) {
      if (identities.get(key) !== snapshot) throw Error('Contradictory Everflow obligation');
      continue;
    }
    identities.set(key, snapshot);
    if (event.status !== 'approved' || !text(event.currency) ||
        typeof event.payout !== 'string' || !/^-?\d{1,24}(?:\.\d{1,18})?$/.test(event.payout) ||
        !Number.isFinite(Date.parse(event.conversion_at))) continue;

    const matches = text(event.order_id) && text(event.transaction_id)
      ? byOrder.get(JSON.stringify([event.order_id, event.transaction_id, event.currency])) ?? [] : [];
    // A campaign relationship is established per sale by exact retained order and
    // transaction evidence. An offer can originate in more than one campaign.
    const origins = matches.filter(order => order.platform === 'next29'
      ? text(event.offer_id) && campaign((order.raw_json ?? order.raw)?.metadata?.nc_campaign_id)
      : order.platform === 'shopify' && /^gid:\/\/shopify\/Order\/\d+$/.test(event.order_id));
    const origin = origins.length === 1 ? origins[0] : null;
    const mirrored = origin?.platform === 'next29' && shopifyMirrorCanonicals.has(origin.canonical_order_id);
    if (platform === 'all' ? !origin && !portfolio : origin?.platform !== platform && !(platform === 'shopify' && mirrored)) continue;
    const amount = event.payout.startsWith('-') ? event.payout.slice(1) : '-' + event.payout;
    obligations.push({amount, currency:event.currency, occurred_at:event.conversion_at, attributed:!!origin});
  }
  return obligations;
}
