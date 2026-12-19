const dates = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const hours = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', timeZone: 'UTC' });

export function displayDate(value: unknown, hourly = false) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? (hourly ? hours : dates).format(time) : '—';
}

export function displayMoney(value: string | null | undefined, currency: string) {
  const match = value?.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return '—';
  const [, sign, whole, fraction = ''] = match;
  // Round decimal text for display without converting the amount to a float.
  const cents = BigInt(whole + fraction.padEnd(2, '0').slice(0, 2)) + BigInt(Number(fraction[2] ?? 0) >= 5 ? 1 : 0);
  const integer = (cents / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : `${currency} `;
  return `${sign && cents !== BigInt(0) ? '−' : ''}${symbol}${integer}.${(cents % BigInt(100)).toString().padStart(2, '0')}`;
}

export function displayObservedCoverage(amount: string, qualified?: number, eligible?: number) {
  if (qualified == null) return `Observed ${amount}`;
  if (eligible != null) return `${amount} · ${qualified}/${eligible}`;
  return `Observed ${amount} · ${qualified} ${qualified === 1 ? 'observation' : 'observations'}`;
}
