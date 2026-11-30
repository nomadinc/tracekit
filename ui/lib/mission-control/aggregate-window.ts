export function missionControlAggregateWindow(to: Date, days: number) {
  const end = new Date(to);
  end.setUTCMinutes(0, 0, 0);
  const start = new Date(end);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}
