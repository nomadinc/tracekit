export function missionControlAggregateWindow(to: Date, days: number) {
  const end = new Date(to);
  end.setUTCMinutes(0, 0, 0);
  const start = new Date(end);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

export function financialSeriesWindowAllowed(full: boolean, query: {from:string;to:string;granularity:'day'|'hour'}, now: number) {
  if (full) return true;
  const end = Date.parse(query.to);
  if (!Number.isFinite(end) || end > now || now - end >= 3605000) return false;
  return [1,7,30,90].some(days => {
    const window = missionControlAggregateWindow(new Date(end),days);
    return window.from === query.from && window.to === query.to && query.granularity === (days === 1 ? 'hour' : 'day');
  });
}
