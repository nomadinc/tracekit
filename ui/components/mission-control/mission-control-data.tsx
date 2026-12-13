"use client";
import { FinancialPeriodDashboard } from "./financial-period-dashboard";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { displayDate } from "./display-format";
import { explorerClientParams } from "@/lib/identity/explorer-read-scope";
import { useIdentity } from "@/components/identity/identity-provider";

type Row = Record<string, any>;
type Result = { rows: Row[]; more: boolean; error?: string; };
function useSection(path: string | null, field: string, scope: string) {
  const [result, setResult] = useState<(Result & { scope: string }) | null>(null);
  useEffect(() => {
    if (!path) return;
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    setResult(null);
    void fetch(path, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error(response.status === 403 || response.status === 404 ? "Restricted or unavailable for this session." : `Source request failed (${response.status}).`);
      const body = await response.json();
      if (body.ok === false || !Array.isArray(body[field])) throw new Error("Source returned an invalid response.");
      if (active) setResult({ scope, rows: body[field], more: Boolean(body.has_more || body.next_offset != null) });
    }).catch(error => { if (!active) return;
      if (!controller.signal.aborted) setResult({ scope, rows: [], more: false, error: error.message });
      else setResult({ scope, rows: [], more: false, error: "Request timed out. Refresh to retry." });
    }).finally(() => clearTimeout(timeout));
    return () => { active = false; controller.abort(); clearTimeout(timeout); };
  }, [path, field, scope]);
  return result?.scope === scope ? result : null;
}
function State({ result }: { result: Result | null }) {
  return !result ? <p role="status">Loading…</p> : result.error ? <p role="alert">{result.error}</p> : !result.rows.length ? <p>No records returned by this source.</p> : null;
}
const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
export function MissionControlData({ organizationId, businessContextId, portfolioOwnerKey }: { organizationId: string; businessContextId?: string; portfolioOwnerKey?:string|null }) {
  const { session } = useIdentity();
  const org = session.activeOrganizationId || organizationId;
  const scope = `${org}:${session.activeBusinessContextId || ""}`;
  const [owner, setOwner] = useState({ session, scope, generation: 0 });
  const changed = owner.session !== session || owner.scope !== scope;
  if (changed) setOwner({ session, scope, generation: owner.generation + 1 });
  const requestScope = `${scope}:${owner.generation}`;
  const context = session.activeBusinessContextId;
  const query = context && org === organizationId && context === businessContextId
    ? explorerClientParams({ organizationId: org, businessContextId: context, workspaceId: context })
    : null;
  const orderRead = useSection(query && `/api/customer-orders?${query}&limit=100&offset=0`, "orders", requestScope);
  const customerRead = useSection(query && `/api/customers?${query}&limit=50`, "customers", requestScope);
  const offerRead = useSection("/api/offers", "offers", requestScope);
  const orders = changed || !query ? null : orderRead;
  const customers = changed || !query ? null : customerRead;
  const offers = changed ? null : offerRead;
  const validCustomers = customers && !customers.error;
  const attributionKnown = validCustomers && customers.rows.length > 0 && customers.rows.every(row => typeof row.has_attribution === "boolean");
  const attributed = attributionKnown ? customers.rows.filter(row => row.has_attribution === true).length : null;
  const sample = (result: Result | null) => result && !result.error && result.rows.length
    ? `${result.rows.length}${result.more ? "+" : ""}` : "—";
  const operationalCards = [
    { title: "Recent orders", value: sample(orders), note: "Workspace sample · latest 100" },
    { title: "Recent customers", value: sample(customers), note: "Workspace sample · latest 50" },
    { title: "Attributed customers", value: attributed ?? "—", note: "Within the loaded customer sample" },
  ];
  const operations = <section aria-label="Operational KPIs">
    <h3 className="mb-3 text-lg font-semibold text-white">Operations</h3>
    <div className="grid gap-3 sm:grid-cols-3">{operationalCards.map(card => <article key={card.title} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
      <h4 className="text-sm font-medium text-slate-400">{card.title}</h4>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-white tabular-nums">{card.value}</p>
      <p className="mt-2 text-xs text-slate-500">{card.note}</p>
    </article>)}</div>
  </section>;

  const activity = <div className="grid gap-4 xl:grid-cols-2">
    <ActivityPanel title="Recent orders" href="/orders" result={orders}>
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-slate-800 text-xs text-slate-400"><tr><th scope="col" className="w-[40%] pb-2">Order</th><th scope="col" className="pb-2">Status</th><th scope="col" className="w-16 pb-2 text-right">Date</th></tr></thead>
        <tbody className="divide-y divide-slate-800/70">
          {orders?.rows.slice(0, 5).map((entry, index) => {
            const order = entry.order;
            const id = order?.platform_order_id || order?.order_id;
            return <tr key={`${id}:${index}`}>
              <td className="break-words py-3 pr-2">{id ? <Link className="text-sky-300 hover:underline" href={`/orders?v=1&order_id=${encodeURIComponent(id)}`}>{order.order_id || id}</Link> : "—"}</td>
              <td className="break-words py-3 pr-2 text-xs text-slate-300">{order?.status_norm || order?.status || "—"}</td>
              <td className="py-3 text-right text-xs text-slate-400">{displayDate(order?.order_ts)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </ActivityPanel>
    <ActivityPanel title="Recent customers" href="/customers" result={customers}>
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-slate-800 text-xs text-slate-400"><tr><th scope="col" className="pb-2">Customer</th><th scope="col" className="w-16 pb-2 text-right">Journeys</th><th scope="col" className="w-20 pb-2 text-right">Activity</th></tr></thead>
        <tbody className="divide-y divide-slate-800/70">
          {customers?.rows.slice(0, 5).map((row, index) => <tr key={row.customer?.id || index}>
            <td className="break-words py-3 pr-2">{row.customer?.id ? <Link className="text-sky-300 hover:underline" href={`/customers?v=1&customer_id=${encodeURIComponent(row.customer.id)}`}>{row.customer.display_name || row.customer.id}</Link> : "—"}</td>
            <td className="py-3 text-right tabular-nums text-slate-300">{count(row.journey_count) ?? "—"}</td>
            <td className="py-3 text-right text-xs text-slate-400">{displayDate(row.last_activity_at)}</td>
          </tr>)}
        </tbody>
      </table>
    </ActivityPanel>
    <section className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5 xl:col-span-2">
      <div className="flex items-center justify-between gap-3"><h3 className="text-lg font-semibold text-white">Active offers</h3><Link href="/offers" className="text-xs text-sky-300 hover:underline">View offers</Link></div>
      <div className="mt-3 text-sm text-slate-400"><State result={offers} /><ul className="flex flex-wrap gap-2">{offers?.rows.map(row => <li key={row.id}><Link href="/offers" className="inline-block rounded-lg border border-slate-800 px-3 py-1.5 hover:text-white">{row.name} · {row.status}</Link></li>)}</ul></div>
    </section>
  </div>;
  return <FinancialPeriodDashboard operations={operations} activity={activity} shellOrganizationId={organizationId} shellBusinessContextId={businessContextId} portfolioOwnerKey={portfolioOwnerKey} />;
}

function ActivityPanel({ title, href, result, children }: {
  title: string; href: string; result: Result | null; children: ReactNode;
}) {
  return <section className="min-w-0 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 sm:p-6">
    <div className="mb-4 flex items-center justify-between gap-3"><h3 className="text-lg font-semibold text-white">{title}</h3><Link href={href} className="text-xs text-sky-300 hover:underline">View all</Link></div>
    <div className="text-sm text-slate-400"><State result={result} /></div>
    {result?.rows.length ? children : null}
  </section>;
}
