/** Summarize only the authorized, loaded page; never infer missing amounts. */
export function summarizeOrderEvidence(entries: Array<{ order?: Record<string, unknown> }>) {
  const revenues = new Map<string, number>();
  const days = new Map<string, number>();
  let missingMoney = 0;
  for (const entry of entries) {
    const row = entry.order || {};
    const amount = row.gross_amount;
    const currency = typeof row.currency === "string" ? row.currency : "";
    if ((typeof amount === "number" || typeof amount === "string" && amount.trim() !== "") && Number.isFinite(Number(amount)) && /^[A-Z]{3}$/.test(currency)) {
      revenues.set(currency, (revenues.get(currency) || 0) + Number(amount));
    } else missingMoney++;
    if (typeof row.order_ts === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.order_ts) && Number.isFinite(Date.parse(row.order_ts))) {
      const day = row.order_ts.slice(0, 10);
      days.set(day, (days.get(day) || 0) + 1);
    }
  }
  return { revenues, days, missingMoney };
}
