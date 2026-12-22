"use client";
import { CommerceEvidence } from "@/components/records/commerce-evidence";
import { withExplorerReadMode } from "@/lib/identity/explorer-read-scope";
import * as React from "react";
import { useRecordListDialog, scheduleVisibleRecordRefresh, RecordWorkspace, RecordListBody, RecordDetails, useRecordNavigation, type RecordNavigation } from "@/components/records/record-workspace";
import { formatObservedMoney } from "@/lib/reporting/observed-money";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Menu,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import { AccessBoundary } from "@/components/identity/access-control";
import { useIdentity } from "@/components/identity/identity-provider";

import { useShellDrawer } from "@/components/layout/shell-drawer";
import { withDevelopmentIdentity } from "@/lib/identity/development-state";
import { PRODUCTION_ROUTES } from "@/lib/navigation/production-routes";
import {
  normalizeOrderDeepLink,
  orderDeepLinkHref,
  parseOrderDeepLink,
} from "@/lib/orders/deep-link";
import { productionOrderRepository as orderRepository } from "@/lib/orders/production-repository";
import type {
  OrderDeepLinkState,
  OrderListFilter,
  OrderSummary,
  OrderWorkspaceSnapshot,
} from "@/lib/orders/types";
import { OrderDrawerContent } from "./order-drawer-content";
const cash = (v: number) => `${v >= 0 ? "+" : "-"}$${Math.abs(v).toFixed(2)}`;
export function OrderWorkspace() {
  const { session } = useIdentity();
  const params = useSearchParams();
  const navigation = useRecordNavigation(JSON.stringify([session.authenticated, session.identity, session.activeOrganizationId, session.activeBusinessContextId, params.get("scope_mode")]));
  const owner = JSON.stringify([session.authenticated, session.identity.id,
    session.activeOrganizationId, session.activeBusinessContextId,
    params.get("order_id"), params.get("scope_mode")]);
  return (
    <AccessBoundary permission="orders.view" variants={["client", "agency"]}>
      <OrderWorkspaceContent key={owner} navigation={navigation} />
    </AccessBoundary>
  );
}
function OrderWorkspaceContent({ navigation }: { navigation: RecordNavigation }) {
  const router = useRouter(),
    params = useSearchParams(),
    drawer = useShellDrawer();
  const { session, organizations, setActiveOrganization, setActiveBusinessContext } =
    useIdentity();
  const activeOrganization = organizations.find((organization) => organization.id === session.activeOrganizationId) || organizations[0] || null;
  const { authenticated, activeOrganizationId, activeBusinessContextId } = session;
  const readMode = params.get("scope_mode") === "legacy_organization" ? "legacy_organization" as const : "business_context" as const;
  const scope = React.useMemo(() => ({
    authenticated, readMode, workspaceId: readMode === "legacy_organization" ? activeOrganizationId || "" : activeBusinessContextId || "",
    organizationId: activeOrganizationId, businessContextId: readMode === "legacy_organization" ? null : activeBusinessContextId, session,
  }), [session, authenticated, activeOrganizationId, activeBusinessContextId, readMode]);
  const lastDetailRequest = React.useRef<{ scope: typeof scope; id: string } | null>(null);
  const mounted = React.useRef(true);
  const inspectionRequest = React.useRef(0);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const requested = React.useMemo(() => parseOrderDeepLink(params), [params]);
  const [listRevision, setListRevision] = React.useState(0);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [detailFailed, setDetailFailed] = React.useState(false);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [orders, setOrders] = React.useState<OrderSummary[]>([]),
    [snap, setSnap] = React.useState<OrderWorkspaceSnapshot | null>(null),
    [filter, setFilter] = React.useState<OrderListFilter>(navigation.filter),
    [loading, setLoading] = React.useState(true),
    [listOpen, setListOpen] = React.useState(false),
    [replaying, setReplaying] = React.useState(false),
    [replayIndex, setReplayIndex] = React.useState(0);
  const invalidRequestedId = params.has("order_id") && !requested.orderId;
  const normalized = React.useMemo(
    () => invalidRequestedId
      ? { ...normalizeOrderDeepLink(requested, orders, snap), orderId: null }
      : normalizeOrderDeepLink(requested, orders, snap),
    [requested, orders, snap, invalidRequestedId],
  );
  const go = React.useCallback(
    (next: Partial<OrderDeepLinkState>) =>
      router.push(
        withDevelopmentIdentity(withExplorerReadMode(orderDeepLinkHref({ ...normalized, ...next }), readMode), session.identity.id),
        { scroll: false },
      ),
    [normalized, router, session.identity.id, readMode],
  );
  React.useEffect(() => {
    let on = true;
    setLoading(true); setLoadFailed(false);
    const load = (refresh = false) => orderRepository.listOrders(scope, {
      ...filter, offerId: requested.offerId, customerId: requested.customerId,
    }).then(v => { if (on) { setOrders(v); setLoadFailed(false); if (refresh) setListRevision(n=>n+1); } })
      .catch(() => { if (on) { setOrders([]); setSnap(null); setLoadFailed(true); } })
      .finally(() => on && setLoading(false));
    void load();
    const stop = scheduleVisibleRecordRefresh(() => load(true));
    return () => { on = false; stop(); };
  }, [filter, requested.customerId, requested.offerId, scope]);
  React.useEffect(() => {
    // R1: persistent customer links are selectors, never scope authority.
    if (!session.developmentOnly) return;
    if (!requested.orderId || orders.some((o) => o.id === requested.orderId))
      return;
    let on = true;
    orderRepository
      .resolveOrder(scope, requested.orderId)
      .then((r) => {
        if (!on || !r) return;
        if (session.developmentOnly && r.organizationId && r.organizationId !== scope.organizationId)
          setActiveOrganization(r.organizationId);
        if (r.businessContextId && r.businessContextId !== scope.businessContextId) setActiveBusinessContext(r.businessContextId);
      });
    return () => {
      on = false;
    };
  }, [
    orders,
    requested.orderId,
    scope,
    scope.organizationId,
    session.developmentOnly,
    setActiveBusinessContext,
    setActiveOrganization,
  ]);
  React.useEffect(() => {
    if (!normalized.orderId) {
      setDetailLoading(false);
      setDetailFailed(false);
      setSnap(null);
      return;
    }
    let on = true;
    setDetailFailed(false);
    setDetailLoading(true);
    if (lastDetailRequest.current?.scope !== scope || lastDetailRequest.current.id !== normalized.orderId) setSnap(null);
    lastDetailRequest.current = { scope, id: normalized.orderId };
    orderRepository
      .loadWorkspace(scope, normalized.orderId)
      .then((v) => { if (on) setSnap(v?.order.organizationId === scope.organizationId && v.order.id === normalized.orderId ? v : null); })
      .catch(() => { if (on) { setSnap(null); setDetailFailed(true); } })
      .finally(() => { if (on) setDetailLoading(false); });
    return () => {
      on = false;
    };
  }, [normalized.orderId, scope, listRevision]);
  React.useEffect(() => {
    setReplaying(false);
    setReplayIndex(0);
    drawer.closeDrawer();
  }, [normalized.orderId, drawer]);
  React.useEffect(() => {
    const id =
      normalized.drawerId ||
      (normalized.lineId
        ? `financial:${normalized.lineId}`
        : normalized.eventId
          ? `event:${normalized.eventId}`
          : null);
    const request = ++inspectionRequest.current;
    if (!id || !snap) return;
    let on = true;
    orderRepository.loadDrawer(scope, snap.order.id, id).then((r) => {
      if (on && mounted.current && request === inspectionRequest.current && r)
        drawer.openDrawer(<OrderDrawerContent record={r} />, r.title, { onDismiss: () => router.push(withDevelopmentIdentity(orderDeepLinkHref({ ...normalized, drawer: null, drawerId: null, lineId: null, eventId: null, identifierRef: null }), session.identity.id), { scroll: false }) });
    }).catch(() => { /* A failed inspector must not open stale or fabricated content. */ });
    return () => {
      on = false;
    };
  }, [
    drawer,
    normalized.drawerId,
    normalized.eventId,
    normalized.lineId,
    normalized,
    router,
    session.identity.id,
    scope,
    snap,
  ]);
  React.useEffect(() => {
    if (!replaying || !snap) return;
    const t = window.setInterval(
      () =>
        setReplayIndex((i) =>
          i >= snap.timeline.length - 1 ? (setReplaying(false), i) : i + 1,
        ),
      1100,
    );
    return () => clearInterval(t);
  }, [replaying, snap]);
  const inspect = async (id: string) => {
    if (!snap) return;
    const request = ++inspectionRequest.current;
    drawer.closeDrawer();
    try {
      const r = await orderRepository.loadDrawer(scope, snap.order.id, id);
      if (mounted.current && request === inspectionRequest.current && r)
        drawer.openDrawer(<OrderDrawerContent record={r} />, r.title);
    } catch {
      // A failed inspector cannot revive earlier evidence.
    }
  };
  if (invalidRequestedId) return <State text="Order unavailable in the active workspace" />;
  if ((loading || detailLoading) && !snap) return <State text="Loading Order Workspace…" />;
  if (loadFailed || detailFailed) return <State text="Orders are unavailable. Refresh to try again." />;
  if (!snap && requested.orderId) {
    return <State text={`Order ${requested.orderId} could not be loaded from the production Order read path`} />;
  }
  if (!orders.length && !snap) return <State text="No accessible Orders" />;
  if (!snap) return <State text="Order not found" />;
  const active = snap.timeline[replayIndex];
  return (
    <RecordWorkspace label="Orders workspace">
      <OrderList
        orders={orders}
        selected={snap.order.id}
        selectedOrder={snap.order}
        filter={filter}
        setFilter={(value) => { navigation.filter = value; navigation.scrollTop = 0; setFilter(value); }}
        navigation={navigation}
        select={(id) => {
          go({
            orderId: id,
            lineId: null,
            eventId: null,
            identifier: null,
            drawerId: null,
            replay: false,
          });
          setListOpen(false);
        }}
        mobile={listOpen}
        close={() => setListOpen(false)}
      />
      <RecordDetails label="Selected order details" busy={detailLoading}>
        {readMode === "legacy_organization" && <p role="status" className="border-b p-3 text-sm">Legacy organization records · Business Context unassigned</p>}
        <header className="border-b p-5 dark:border-white/10">
          <div className="flex justify-between gap-4">
            <div className="flex min-w-0 gap-3">
              <button
                aria-label="Browse orders"
                onClick={() => setListOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center self-start rounded-lg border lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div>
                <p className="text-[9px] uppercase tracking-[.14em] text-slate-400">
                  Order · {activeOrganization?.name || "Active Client"}
                </p>
                <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">
                  Order {snap.order.number}
                </h1>
                <p className="text-xs text-slate-500">
                  {snap.order.customerName} · {snap.order.status} ·{" "}
                  {snap.order.trackingHealth}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[9px] uppercase text-slate-400">Net Profit</p>
              <strong className={snap.order.profit === null ? "text-sm font-semibold text-slate-500" : "text-3xl"}>
                {snap.order.profit === null ? "Not available" : cash(snap.order.profit)}
              </strong>
              {snap.order.profit !== null ? <p className="text-[10px] font-semibold">✓ {snap.order.profitStatus}</p> : null}
            </div>
          </div>
          <div className="mt-5 grid gap-4 border-t pt-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Revenue", snap.order.revenueAvailable === false ? "Unavailable" : formatObservedMoney(snap.order.revenue, snap.order.currency)],
              [
                "Customer",
                snap.order.sensitiveMasked
                  ? snap.order.customerName
                  : snap.order.customerEmail,
              ],
              ["Evidence coverage", snap.order.trackingHealth],
              ["Attribution source", snap.attribution.trafficSource],
              ["Attribution offer evidence", snap.attribution.offerUrl],
              ["Observed click → purchase", snap.attribution.clickPurchaseDelta],
            ].map(([l, v]) => (
              <div key={l}>
                <p className="text-[9px] uppercase text-slate-400">{l}</p>
                <strong className="break-words text-xs [overflow-wrap:anywhere]">{v}</strong>
              </div>
            ))}
          </div>
        </header>
        <CommerceEvidence records={snap.commerceRecords || []} />
        {!snap.ledger.length ? (
          <section className="m-5 rounded-xl border p-6">
            <h2 className="font-semibold">Profit details not available</h2>
            <p className="mt-2 text-sm text-slate-500">
              TraceKit has not asserted an authoritative Order profit read model for this Order.
            </p>
          </section>
        ) : (
          <section className="m-5 overflow-hidden rounded-xl border-2 border-slate-900 dark:border-white">
            <div className="border-b p-5">
              <h2 className="text-lg font-semibold">Profit Ledger</h2>
              <p className="text-xs text-slate-500">
                What the Customer paid, where every dollar went, and what
                remained.
              </p>
            </div>
            {[
              "Revenue",
              "Commercial composition",
              "Costs",
              "Shipping",
              "Taxes",
              "Result",
            ].map((group) => (
              <div key={group}>
                <h3 className="bg-slate-50 px-5 py-2 text-[9px] font-semibold uppercase tracking-[.14em] dark:bg-white/5">
                  {group}
                </h3>
                {snap.ledger
                  .filter((l) => l.group === group)
                  .map((l) => (
                    <button
                      key={l.id}
                      onClick={() =>
                        go({
                          focus: "ledger",
                          lineId: l.id,
                          drawerId: l.drawerId,
                        })
                      }
                      className={`grid w-full grid-cols-[1fr_auto] gap-4 border-t px-5 py-3 text-left ${l.id === "net-profit" ? "text-base font-bold" : "text-xs"}`}
                    >
                      <span>
                        <strong>{l.label}</strong>
                        <span className="ml-2 text-[10px] font-normal text-slate-500">
                          {l.source}
                        </span>
                      </span>
                      <span className="tabular-nums">{cash(l.amount)}</span>
                    </button>
                  ))}
              </div>
            ))}
          </section>
        )}
        {snap.ledger.length ? <div className="grid gap-5 p-5 xl:grid-cols-2">
          <section className="rounded-xl border">
            <Title text="What Was Sold" />
            <div className="p-5 text-xs">
              <p>
                <strong>Main Product:</strong> {snap.commercial.mainProduct}
              </p>
              <p className="mt-2">
                <strong>Order Bumps:</strong>{" "}
                {snap.commercial.orderBumps.join(", ")}
              </p>
              <p className="mt-2">
                <strong>Upsells:</strong> {snap.commercial.upsells.join(", ")}
              </p>
              <p className="mt-2">
                Quantity {snap.commercial.quantity} · Discounts $
                {snap.commercial.discounts.toFixed(2)} · Tax collected $
                {snap.commercial.taxCollected.toFixed(2)}
              </p>
            </div>
          </section>
          <section className="rounded-xl border">
            <Title text="Shipping" />
            <button
              onClick={() => inspect("financial:net-shipping")}
              className="grid w-full grid-cols-2 gap-3 p-5 text-left text-xs"
            >
              <span>Shipping Charged</span>
              <strong className="text-right">
                {cash(snap.shipping.charged)}
              </strong>
              <span>Actual Shipping Cost</span>
              <strong className="text-right">
                {cash(-snap.shipping.actual)}
              </strong>
              <span>Packaging</span>
              <strong className="text-right">
                {cash(-snap.shipping.packaging)}
              </strong>
              <span className="border-t pt-2">Net Shipping Margin</span>
              <strong className="border-t pt-2 text-right">
                {cash(snap.shipping.margin)}
              </strong>
            </button>
          </section>
        </div> : null}
        <section className="mx-5 mb-5 rounded-xl border">
          <Title text="Attribution Evidence" />
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            {Object.entries(snap.attribution).map(([k, v]) => (
              <button
                key={k}
                disabled={!snap.timeline.length}
                onClick={() => { if (snap.timeline[0]) void inspect(`event:${snap.timeline[0].id}`); }}
                className="rounded-lg border p-3 text-left"
              >
                <span className="block text-[9px] uppercase text-slate-400">
                  {k === "offerUrl" ? "Attributed Offer" : k === "clickPurchaseDelta" ? "Click → Purchase" : k.replace(/([A-Z])/g, " $1")}
                </span>
                <strong className="break-words text-xs [overflow-wrap:anywhere]">{v}</strong>
              </button>
            ))}
          </div>
          <div className="flex gap-2 border-t p-4">
            <button
              onClick={() =>
                router.push(
                  withDevelopmentIdentity(withExplorerReadMode(PRODUCTION_ROUTES.customers({ customerId: snap.relatedCustomer.id, offerId: snap.relatedOffer.id, focus: "journey" }), readMode), session.identity.id),
                )
              }
              className="rounded-lg border px-3 py-2 text-xs font-semibold"
            >
              Customer · {snap.relatedCustomer.name}
            </button>
            <button
              onClick={() =>
                router.push(
                  withDevelopmentIdentity(PRODUCTION_ROUTES.offers({ offerId: snap.relatedOffer.id, focus: "summary" }), session.identity.id),
                )
              }
              className="rounded-lg border px-3 py-2 text-xs font-semibold"
            >
              Offer · {snap.relatedOffer.name}
            </button>
          </div>
        </section>
        <section className="m-5 rounded-xl border">
          <div className="flex justify-between border-b p-5">
            <div>
              <h2 className="font-semibold">Acquisition Journey evidence</h2>
              <p className="text-xs text-slate-500">
                Acquisition events are separate from the commerce and payment observations above.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                disabled={!snap.timeline.length}
                onClick={() => setReplaying((v) => !v)}
                className="rounded-lg border p-2"
              >
                {replaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
              </button>
              <button
                onClick={() => {
                  setReplaying(false);
                  setReplayIndex(0);
                }}
                className="rounded-lg border p-2"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                onClick={() =>
                  setReplayIndex((i) =>
                    Math.min(snap.timeline.length - 1, i + 1),
                  )
                }
                className="rounded-lg border p-2"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                disabled={!active}
                onClick={() => { if (active) void inspect(`event:${active.id}`); }}
                className="rounded-lg border px-3 text-xs"
              >
                Inspect active
              </button>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto p-5">
            {snap.timeline.map((e, i) => (
              <button
                key={e.id}
                title={`${e.timestamp} · ${e.status} · ${e.confidence}`}
                onFocus={() => setReplayIndex(i)}
                onClick={() =>
                  go({
                    focus: "timeline",
                    eventId: e.id,
                    drawerId: `event:${e.id}`,
                  })
                }
                className={`min-w-[145px] rounded-xl border p-3 text-left ${e.id === normalized.eventId || (i === replayIndex && replaying) ? "border-2 border-slate-950 bg-slate-50 dark:border-white dark:bg-white/10" : ""}`}
              >
                <span className="text-[9px] uppercase">
                  {i + 1} · {e.status}
                </span>
                <strong className="mt-1 block text-xs">{e.label}</strong>
                {e.context ? <span className="mt-1 block text-[10px] font-semibold">{e.context}</span> : null}
                {e.attributionContext ? <span className="mt-1 block text-[10px] text-slate-500">{e.attributionContext}</span> : null}
                <span className="mt-2 block text-[10px] text-slate-500">
                  {e.timestamp}
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className="m-5 grid gap-3 lg:grid-cols-2">
          {snap.intelligence.map((i) => (
            <button
              key={i.id}
              onClick={() => inspect(`intelligence:${i.id}`)}
              className="flex gap-3 rounded-xl border border-violet-200 bg-violet-50/50 p-4 text-left dark:border-violet-400/30 dark:bg-violet-400/10"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                <strong className="block text-xs">
                  TraceKit Intelligence · future add-on
                </strong>
                <span className="text-[10px]">{i.fact}</span>
              </span>
            </button>
          ))}
        </section>
        {snap.waitingOn.length ? (
          <p className="m-5 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
            <AlertTriangle className="h-4 w-4" />
            Estimated · Waiting on {snap.waitingOn.join(", ")}
          </p>
        ) : null}
      </RecordDetails>
    </RecordWorkspace>
  );
}
function OrderList({
  orders,
  selected,
  selectedOrder,
  filter,
  setFilter,
  select,
  mobile,
  close,
  navigation,
}: {
  orders: OrderSummary[];
  selected: string;
  selectedOrder: OrderSummary | null;
  filter: OrderListFilter;
  setFilter: (f: OrderListFilter) => void;
  select: (id: string) => void;
  mobile: boolean;
  close: () => void;
  navigation: RecordNavigation;
}) {
  const dialog = useRecordListDialog(mobile, close);
  return (
    <aside ref={dialog} aria-label="Order navigation" role={mobile ? "dialog" : undefined} aria-modal={mobile || undefined} onKeyDown={(event) => { if (event.key === "Escape" && mobile) close(); }}
      className={`${mobile ? "fixed inset-0 z-40 flex w-full" : "hidden w-[280px] lg:flex"} min-h-0 shrink-0 flex-col border-r border-white/10 bg-[#0b0e14] text-slate-100`}
    >
      <div className="flex shrink-0 justify-between border-b p-4">
        <div>
          <h2 className="font-semibold">Orders</h2>
          <p className="text-[10px] text-slate-500">
            {orders.length} accessible
          </p>
        </div>
        {mobile ? (
          <button aria-label="Close order list" onClick={close}>
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <div className="shrink-0 border-b p-3">
        <label className="flex gap-2 rounded-lg border px-3 py-2">
          <Search className="h-3.5 w-3.5" />
          <input
            value={filter.query || ""}
            onChange={(e) => setFilter({ ...filter, query: e.target.value })}
            aria-label="Search Orders"
            placeholder="Search Orders"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
          />
        </label>
      </div>
      <RecordListBody navigation={navigation} label="Orders list">
        {orders.map((o) => {
          const displayed = o.id === selected && selectedOrder ? selectedOrder : o;
          return (
          <button
            key={o.id}
            onClick={() => select(o.id)}
            aria-pressed={o.id === selected}
            className={`w-full border-b p-4 text-left ${o.id === selected ? "border-l-4 border-l-slate-950 bg-slate-50 dark:border-l-white dark:bg-white/10" : ""}`}
          >
            <span className="flex justify-between">
              <strong className="text-xs">{o.number}</strong>
              <strong className="text-xs">
                {displayed.profit === null ? "Not available" : cash(displayed.profit)}
              </strong>
            </span>
            <p className="mt-1 text-[10px] text-slate-500">
              {displayed.customerName}<br />Order placed · {o.date}
            </p>
            <p className="mt-1 text-[10px]">
              {displayed.profit === null ? "Profit not available" : `${displayed.scenario} · ${displayed.profitStatus}`}
            </p>
            <p className="mt-1 flex gap-1 text-[9px]">
              <ShieldCheck className="h-3 w-3" />
              Evidence {displayed.trackingHealth}
            </p>
          </button>
          );
        })}
      </RecordListBody>
    </aside>
  );
}
const Title = ({ text }: { text: string }) => (
  <h2 className="border-b px-5 py-4 text-sm font-semibold">{text}</h2>
);
const State = ({ text }: { text: string }) => (
  <div className="rounded-2xl border border-white/10 bg-white/[.035] p-8 text-slate-100">
    <h2 className="font-semibold">{text}</h2>
  </div>
);
