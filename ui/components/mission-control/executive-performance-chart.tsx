"use client";
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { addAmounts } from "../../../shared/product-cost-profitability";

export type ObservedOrder = { order?: { order_ts?: string; gross_amount?: unknown; currency?: string; [key: string]: unknown } };
const series = ["Revenue", "Profit", "COGS", "Affiliate payouts", "Refunds", "Chargebacks", "Merchant Fees", "Advertising spend"];
export function observedSeries(entries: ObservedOrder[], from: number, to: number, currency: string, hourly: boolean) {
  const buckets = new Map<string, { amounts: string[]; missing: boolean; orders: number }>();
  for (const entry of entries) {
    const row = entry.order, time = Date.parse(row?.order_ts || "");
    if (!Number.isFinite(time) || time < from || time >= to) continue;
    const label = new Date(time).toISOString().slice(0, hourly ? 13 : 10);
    const bucket = buckets.get(label) || { amounts: [], missing: false, orders: 0 };
    bucket.orders++;
    if (row?.currency === currency) {
      const value = row.gross_amount;
      if ((typeof value === "string" || typeof value === "number") && /^\d+(?:\.\d+)?$/.test(String(value))) bucket.amounts.push(String(value));
      else bucket.missing = true;
    } else if (!row?.currency) bucket.missing = true;
    buckets.set(label, bucket);
  }
  // Include unknown intervals explicitly so lines cannot bridge missing observations.
  const step = hourly ? 3600000 : 86400000;
  for (let time = Math.floor(from / step) * step; time < to; time += step) {
    const label = new Date(time).toISOString().slice(0, hourly ? 13 : 10);
    if (!buckets.has(label)) buckets.set(label, { amounts: [], missing: true, orders: 0 });
  }
  return Array.from(buckets).sort(([a], [b]) => a.localeCompare(b)).map(([date, bucket]) => {
    const exact = bucket.amounts.length && !bucket.missing ? addAmounts(bucket.amounts) : null;
    const numeric = exact === null ? null : Number(exact);
    return { date, revenue: numeric !== null && Number.isFinite(numeric) && Math.abs(numeric) <= Number.MAX_SAFE_INTEGER ? numeric : null, orders: bucket.orders };
  });
}
export function ExecutivePerformanceChart({ entries, loading, error }: { entries: ObservedOrder[]; loading: boolean; error?: string }) {
  const [range, setRange] = useState("30");
  const [currency, setCurrency] = useState("USD");
  const [enabled, setEnabled] = useState(true);
  const [comparison, setComparison] = useState(false);
  const [merchantEnabled, setMerchantEnabled] = useState(false);
  const [feeBasis, setFeeBasis] = useState("Actual");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const currencies = Array.from(new Set(entries.map(e => e.order?.currency).filter((v): v is string => typeof v === "string" && /^[A-Z]{3}$/.test(v)))).sort();
  const selectedCurrency = currencies.includes(currency) ? currency : currencies[0] || "USD";
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const start = range === "custom" ? Date.parse(fromDate) : today.getTime() - (range === "yesterday" ? 1 : Number(range) - 1) * 86400000;
  const end = range === "custom" ? Date.parse(toDate) + 86400000 : range === "yesterday" ? today.getTime() : Date.now();
  const validWindow = Number.isFinite(start) && Number.isFinite(end) && start < end && end - start <= 366 * 86400000;
  const rows = useMemo(() => validWindow ? observedSeries(entries, start, end, selectedCurrency, end - start <= 2 * 86400000) : [], [entries, start, end, selectedCurrency, validWindow]);
  const hasRevenue = rows.some(r => r.revenue !== null);
  return <section className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5 sm:p-7" aria-label="Financial performance">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs uppercase tracking-[.2em] text-slate-500">Performance overview</p><h3 className="mt-2 text-xl font-semibold text-slate-100">Financial performance</h3><p className="mt-1 text-xs text-slate-400">Observed order value · UTC · loaded sample, not certified period revenue</p></div>
    <select aria-label="Chart currency" value={selectedCurrency} onChange={e => setCurrency(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm">{(currencies.length ? currencies : ["USD"]).map(c => <option key={c}>{c}</option>)}</select></div>
    <div className="my-5 flex flex-wrap gap-2" role="group" aria-label="Date range">{[["1", "Today"], ["yesterday", "Yesterday"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["custom", "Custom"]].map(([value, title]) => <button key={value} aria-pressed={range === value} onClick={() => setRange(value)} className={`rounded-lg px-3 py-2 text-xs ${range === value ? "bg-blue-500/20 text-blue-200 ring-1 ring-blue-500/40" : "bg-slate-900 text-slate-400 hover:text-white"}`}>{title}</button>)}</div>
    {range === "custom" && <div className="mb-4 flex flex-wrap gap-3"><label className="text-xs text-slate-400">From<input aria-label="Start date" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="ml-2 rounded bg-slate-900 p-2" /></label><label className="text-xs text-slate-400">Through<input aria-label="End date" type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="ml-2 rounded bg-slate-900 p-2" /></label></div>}
    <div className="flex flex-wrap gap-x-5 gap-y-3 text-xs">{series.map((name, i) => <label key={name} className={i ? "text-slate-500" : "text-blue-300"}><input type="checkbox" checked={i === 0 ? enabled : i === 6 ? merchantEnabled : false} disabled={i !== 0 && i !== 6} onChange={() => i === 6 ? setMerchantEnabled(v => !v) : setEnabled(v => !v)} className="mr-2 accent-blue-500" />{name}{i !== 0 && <span className="sr-only"> — dated source unavailable</span>}</label>)}</div>
    {merchantEnabled && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-violet-400/20 bg-violet-400/5 p-3 text-xs text-violet-200"><label>Fee evidence <select aria-label="Merchant fee evidence" value={feeBasis} onChange={e => setFeeBasis(e.target.value)} className="ml-2 rounded border border-slate-700 bg-slate-950 p-2">{["Actual", "Forecasted", "Reconciled"].map(basis => <option key={basis}>{basis}</option>)}</select></label><span>{feeBasis} merchant fees: Unavailable · qualified dated contract not connected. Forecasts are estimates.</span></div>}
    <div className="mt-7 h-72" aria-label="Revenue time series">
    {loading ? <div role="status" className="grid h-full place-items-center text-sm text-slate-400">Loading authorized evidence…</div> : error || !validWindow || !hasRevenue || !enabled ? <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/30 text-center"><span className="text-3xl text-slate-600">—</span><p className="mt-3 text-sm text-slate-300">{error || (!validWindow ? "Choose a valid date range of up to 366 days." : !enabled ? "Revenue series hidden" : "Financial series unavailable")}</p><p className="mt-2 max-w-md text-xs leading-5 text-slate-500">Missing or restricted observations are never plotted as zero. Complete dated cost and profit series are not supplied by the current contract. Merchant Fees are unavailable until a qualified actual, forecasted or reconciled series is supplied.</p></div> : <ResponsiveContainer width="100%" height="100%"><LineChart data={rows} margin={{ top: 10, right: 18, bottom: 8, left: 4 }}><CartesianGrid stroke="#1e293b" strokeDasharray="3 6" vertical={false} /><XAxis dataKey="date" stroke="#64748b" tickLine={false} axisLine={false} minTickGap={45} tick={{ fontSize: 11 }} /><YAxis stroke="#64748b" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} width={65} /><Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 12 }} formatter={value => [`${selectedCurrency} ${value}`, "Observed order value"]} /><Line name="Revenue" type="linear" dataKey="revenue" stroke="#60a5fa" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} /></LineChart></ResponsiveContainer>}
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4 text-xs text-slate-500"><label><input type="checkbox" checked={comparison} onChange={e => setComparison(e.target.checked)} className="mr-2 accent-blue-500" />Previous period</label><span>{comparison ? "Comparison unavailable · complete equal-window coverage is not established." : "Gaps indicate unavailable evidence; absent time buckets do not certify zero sales."}</span></div>
  </section>;
}
