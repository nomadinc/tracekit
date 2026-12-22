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
  UserRound,
  X,
} from "lucide-react";
import { AccessBoundary } from "@/components/identity/access-control";
import { useIdentity } from "@/components/identity/identity-provider";
import { productionCustomerRepository as customerRepository } from "@/lib/customers/production-repository";
import { useShellDrawer } from "@/components/layout/shell-drawer";
import {
  customerDeepLinkHref,
  normalizeCustomerDeepLink,
  parseCustomerDeepLink,
} from "@/lib/customers/deep-link";
import { withDevelopmentIdentity } from "@/lib/identity/development-state";
import { PRODUCTION_ROUTES } from "@/lib/navigation/production-routes";
import type {
  CustomerDeepLinkState,
  CustomerListFilter,
  CustomerSummary,
  CustomerWorkspaceSnapshot,
} from "@/lib/customers/types";
import { CustomerDrawerContent } from "./customer-drawer-content";
const money = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);
export function CustomerWorkspace() {
  const { session } = useIdentity();
  const params = useSearchParams();
  const navigation = useRecordNavigation(JSON.stringify([session.authenticated, session.identity, session.activeOrganizationId, session.activeBusinessContextId, params.get("scope_mode")]));
  const owner = JSON.stringify([session.authenticated, session.identity.id,
    session.activeOrganizationId, session.activeBusinessContextId,
    params.get("customer_id"), params.get("scope_mode")]);
  return (
    <AccessBoundary permission="customers.view" variants={["client", "agency"]}>
      <CustomerWorkspaceContent key={owner} navigation={navigation} />
    </AccessBoundary>
  );
}
function CustomerWorkspaceContent({ navigation }: { navigation: RecordNavigation }) {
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
  const [listRevision, setListRevision] = React.useState(0);
  const lastDetailRequest = React.useRef<{ scope: typeof scope; id: string } | null>(null);
  const mounted = React.useRef(true);
  const inspectionRequest = React.useRef(0);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const requested = React.useMemo(
    () => parseCustomerDeepLink(params),
    [params],
  );
  const [customers, setCustomers] = React.useState<CustomerSummary[]>([]),
    [snapshot, setSnapshot] = React.useState<CustomerWorkspaceSnapshot | null>(
      null,
    ),
    [filter, setFilter] = React.useState<CustomerListFilter>(navigation.filter),
    [loading, setLoading] = React.useState(true),
    [error, setError] = React.useState<string | null>(null),
    [detailPending, setDetailPending] = React.useState(false),
    [detailFailed, setDetailFailed] = React.useState(false),
    [listOpen, setListOpen] = React.useState(false),
    [replaying, setReplaying] = React.useState(false),
    [replayIndex, setReplayIndex] = React.useState(0);
  // R1 render-time owner fence: never paint a prior customer or tenant while
  // a new authenticated scope/record selection is resolving.
  const snapshotOwner = React.useMemo(() => ({
    organizationId: scope.organizationId,
    businessContextId: scope.businessContextId,
    customerId: requested.customerId,
  }), [scope.organizationId, scope.businessContextId, requested.customerId]);
  const [ownedSnapshot, setOwnedSnapshot] = React.useState<{
    owner: typeof snapshotOwner; value: CustomerWorkspaceSnapshot | null;
  } | null>(null);
  const ownerRef = React.useRef(snapshotOwner);
  ownerRef.current = snapshotOwner;
  const visibleSnapshot = ownedSnapshot?.owner === snapshotOwner &&
    ownedSnapshot.value?.customer.id === (requested.customerId || ownedSnapshot.value?.customer.id) &&
    ownedSnapshot.value?.customer.organizationId === scope.organizationId;
  const invalidRequestedId = params.has("customer_id") && !requested.customerId;
  const normalized = React.useMemo(
    () => invalidRequestedId
      ? { ...normalizeCustomerDeepLink(requested, customers, snapshot), customerId: null }
      : normalizeCustomerDeepLink(requested, customers, snapshot),
    [requested, customers, snapshot, invalidRequestedId],
  );
  const go = React.useCallback(
    (next: Partial<CustomerDeepLinkState>) =>
      router.push(
        withDevelopmentIdentity(
          withExplorerReadMode(customerDeepLinkHref({ ...normalized, ...next }), readMode),
          session.identity.id,
        ),
        { scroll: false },
      ),
    [normalized, router, session.identity.id, readMode],
  );
  React.useEffect(() => {
    let on = true;
    setLoading(true); setError(null);
    const load = (refresh = false) => customerRepository.listCustomers(scope, { ...filter, offerId: requested.offerId })
      .then(v => { if (on) { setCustomers(v); setError(null); if (refresh) setListRevision(n=>n+1); } })
      .catch(e => { if (on) setError(e instanceof Error ? e.message : "Repository unavailable"); })
      .finally(() => on && setLoading(false));
    void load();
    const stop = scheduleVisibleRecordRefresh(() => load(true));
    return () => { on = false; stop(); };
  }, [filter, requested.offerId, scope]);
  React.useEffect(() => {
    // R1: do not resolve a record URL into a persistent scope mutation.
    if (!session.developmentOnly) return;
    if (
      !requested.customerId ||
      customers.some((c) => c.id === requested.customerId)
    )
      return;
    let on = true;
    customerRepository
      .resolveCustomer(scope, requested.customerId)
      .then((r) => {
        if (!on || !r) return;
        if (session.developmentOnly && r.organizationId && r.organizationId !== session.activeOrganizationId)
          setActiveOrganization(r.organizationId);
        if (r.businessContextId && r.businessContextId !== session.activeBusinessContextId) setActiveBusinessContext(r.businessContextId);
      });
    return () => {
      on = false;
    };
  }, [
    customers,
    requested.customerId,
    scope,
    session.developmentOnly,
    setActiveBusinessContext,
    setActiveOrganization,
  ]);
  React.useEffect(() => {
    if (!normalized.customerId) {
      setDetailPending(false);
      setDetailFailed(false);
      setSnapshot(null);
      return;
    }
    let on = true;
    setDetailPending(true);
    setDetailFailed(false);
    if (lastDetailRequest.current?.scope !== scope || lastDetailRequest.current.id !== normalized.customerId) setSnapshot(null);
    lastDetailRequest.current = { scope, id: normalized.customerId };
    customerRepository
      .loadWorkspace(scope, normalized.customerId)
      .then((v) => { if (on && ownerRef.current === snapshotOwner) { setSnapshot(v); setOwnedSnapshot({ owner: snapshotOwner, value: v }); } })
      .catch(() => { if (on) { setSnapshot(null); setDetailFailed(true); } })
      .finally(() => { if (on) setDetailPending(false); });
    return () => {
      on = false;
    };
  }, [normalized.customerId, scope, snapshotOwner, listRevision]);
  React.useEffect(() => {
    setReplaying(false);
    setReplayIndex(0);
    drawer.closeDrawer();
  }, [normalized.customerId, drawer]);
  React.useEffect(() => {
    const id =
      normalized.drawerId ||
      (normalized.eventId
        ? `event:${normalized.eventId}`
        : normalized.orderId
          ? `order:${normalized.orderId}`
          : null);
    const request = ++inspectionRequest.current;
    if (!id || !snapshot || !visibleSnapshot) return;
    let on = true;
    customerRepository.loadDrawer(scope, snapshot.customer.id, id).then((r) => {
      if (on && mounted.current && request === inspectionRequest.current && r)
        drawer.openDrawer(<CustomerDrawerContent record={r} />, r.title, { onDismiss: () => router.push(withDevelopmentIdentity(customerDeepLinkHref({ ...normalized, drawer: null, drawerId: null, eventId: null, identifierRef: null, orderId: null }), session.identity.id), { scroll: false }) });
    }).catch(() => { /* A failed inspector must not open stale or fabricated content. */ });
    return () => {
      on = false;
    };
  }, [
    drawer,
    normalized.drawerId,
    normalized.eventId,
    normalized.orderId,
    normalized,
    router,
    session.identity.id,
    scope,
    snapshot,
    visibleSnapshot,
  ]);
  React.useEffect(() => {
    if (!replaying || !snapshot) return;
    const t = window.setInterval(
      () =>
        setReplayIndex((i) =>
          i >= snapshot.journey.length - 1 ? (setReplaying(false), i) : i + 1,
        ),
      1100,
    );
    return () => window.clearInterval(t);
  }, [replaying, snapshot]);
  const inspect = async (id: string) => {
    if (!snapshot) return;
    const request = ++inspectionRequest.current;
    drawer.closeDrawer();
    try {
      const r = await customerRepository.loadDrawer(scope, snapshot.customer.id, id);
      if (mounted.current && request === inspectionRequest.current && r)
        drawer.openDrawer(<CustomerDrawerContent record={r} />, r.title);
    } catch {
      // A failed inspector cannot revive earlier evidence.
    }
  };
  if (invalidRequestedId) return <State title="Customer unavailable in the active workspace" />;
  if (snapshot && !visibleSnapshot)
    return <State title="Loading Customer Workspace…" />;
  if ((loading || detailPending) && !snapshot)
    return <State title="Loading Customer Workspace…" />;
  if (error || detailFailed)
    return <State title="Customer Workspace unavailable" detail="Refresh to try again." />;
  if (requested.customerId && !visibleSnapshot)
    return <State title="Customer unavailable in the active workspace" />;
  if (!snapshot && !customers.length && !String(filter.query || "").trim())
    return <State title="No customers available" detail="There are no customers available in the current workspace." />;
  if (!snapshot && customers.length) return <State title="Customer not found" />;
  const active = snapshot?.journey[replayIndex] || null;
  return (
    <RecordWorkspace label="Customers workspace">
      <CustomerList
        customers={customers}
        selected={snapshot?.customer.id || ""}
        emptyQuery={String(filter.query || "").trim()}
        filter={filter}
        setFilter={(value) => { navigation.filter = value; navigation.scrollTop = 0; setFilter(value); }}
        navigation={navigation}
        select={(id) => {
          go({
            customerId: id,
            eventId: null,
            identifier: null,
            orderId: null,
            drawerId: null,
            replay: false,
          });
          setListOpen(false);
        }}
        mobile={listOpen}
        close={() => setListOpen(false)}
      />
      <RecordDetails label="Selected customer details" busy={detailPending}>
        {readMode === "legacy_organization" && <p role="status" className="border-b p-3 text-sm">Legacy organization records · Business Context unassigned</p>}
        {!snapshot ? (
          <div className="p-8 text-sm text-slate-500">No customer is selected. Refine or clear the search to continue.</div>
        ) : (
        <>
        <header className="border-b p-5 dark:border-white/10">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 gap-3">
              <button
                aria-label="Browse customers"
                onClick={() => setListOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center self-start rounded-lg border lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <span className="flex h-10 w-10 items-center justify-center rounded-full border">
                <UserRound className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[9px] uppercase tracking-[.14em] text-slate-400">
                  Customer · {activeOrganization?.name || "Active Client"}
                </p>
                <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">
                  {snapshot.customer.name}
                </h1>
                <p className="text-xs text-slate-500">
                  {snapshot.customer.status} ·{" "}
                  {snapshot.customer.sensitiveMasked
                    ? "Sensitive details masked"
                    : snapshot.customer.email}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[9px] uppercase text-slate-400">Profit</p>
              <strong className={snapshot.customer.profitAvailable === false ? "text-sm font-semibold text-slate-500" : "text-3xl"}>
                {snapshot.customer.profitAvailable === false ? "Not available" : money(snapshot.customer.profit)}
              </strong>
              {snapshot.customer.profitAvailable !== false ? <p className="text-[10px] font-semibold">{snapshot.customer.profitStatus}</p> : null}
            </div>
          </div>
          <div className="mt-5 grid gap-4 border-t pt-4 sm:grid-cols-3 lg:grid-cols-6 dark:border-white/10">
            {[
              ["Observed revenue", snapshot.lifetimeRevenueAvailable === false ? "Unavailable" : formatObservedMoney(snapshot.lifetimeRevenue, snapshot.revenueCurrency)],
              ["First observed", snapshot.customerSince],
              ["Attribution evidence", snapshot.firstTouch],
              ["Last linked purchase", snapshot.lastPurchase],
              ["Evidence coverage", snapshot.customer.trackingHealth],
              ["Canonical Journey", snapshot.journeyId],
            ].map(([l, v]) => (
              <div key={l}>
                <p className="text-[9px] uppercase text-slate-400">{l}</p>
                <strong className="text-xs">{v}</strong>
              </div>
            ))}
          </div>
        </header>
        <CommerceEvidence records={snapshot.commerceRecords || []} title="Purchase history and commerce activity" />
        {snapshot.purchaseHistoryComplete === false ? <p role="status" className="mx-5 text-sm text-slate-400">This bounded customer detail contains the first 500 related orders. Open Orders for the complete paginated purchase history. Lifetime totals remain unavailable for this partial read.</p> : null}
        <section className="border-b p-5 dark:border-white/10">
          <div className="flex flex-wrap justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Customer Evidence Timeline</h2>
              <p className="text-[11px] text-slate-500">
                Retained Journey, attribution, commerce, and relationship evidence in observed order.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                disabled={!snapshot.journey.length}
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
                    Math.min(snapshot.journey.length - 1, i + 1),
                  )
                }
                className="rounded-lg border p-2"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                onClick={() => active && inspect(`event:${active.id}`)} disabled={!active}
                className="rounded-lg border px-3 text-xs font-semibold"
              >
                Inspect active
              </button>
            </div>
          </div>
          <div className="mt-5 flex gap-2 overflow-x-auto pb-3">
            {snapshot.journey.map((e, i) => (
              <button
                key={e.id}
                title={`${e.timestamp} · ${e.domain} · ${e.trackingStatus}`}
                onFocus={() => setReplayIndex(i)}
                onClick={() =>
                  go({
                    focus: "journey",
                    eventId: e.id,
                    drawerId: `event:${e.id}`,
                  })
                }
                className={`min-w-[150px] rounded-xl border p-3 text-left focus:ring-2 ${e.id === normalized.eventId || (i === replayIndex && replaying) ? "border-2 border-slate-950 bg-slate-50 dark:border-white dark:bg-white/10" : "dark:border-white/10"}`}
              >
                <span className="text-[9px] uppercase text-slate-400">
                  {i + 1} · {e.role}
                </span>
                <strong className="mt-1 block text-xs">{e.name}</strong>
                <span className="mt-2 block text-[10px] text-slate-500">
                  {e.timestamp}
                </span>
                <span className="mt-1 block text-[10px] font-semibold">
                  {e.status} · {e.confidence}
                </span>
              </button>
            ))}
          </div>
        </section>
        <div className="grid gap-5 p-5 xl:grid-cols-2">
          <section className="rounded-xl border dark:border-white/10">
            <Title text="Evidence Coverage" />
            <button
              onClick={() => inspect("tracking")}
              className="w-full p-5 text-left"
            >
              <strong className="flex gap-2">
                <ShieldCheck className="h-5 w-5" />
                {snapshot.customer.trackingHealth}
              </strong>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-[.12em] text-slate-500">Evidence state, not a customer score</p>
              <p className="mt-2 text-xs text-slate-500">
                {snapshot.trackingExplanation}
              </p>
              <span className="mt-3 block text-xs font-semibold">
                Explain · Evidence →
              </span>
            </button>
            {snapshot.privacySignals.map((p) => (
              <button
                key={p.id}
                onClick={() => inspect(`privacy:${p.id}`)}
                className="flex w-full gap-3 border-t p-4 text-left dark:border-white/10"
              >
                <AlertTriangle className="h-4 w-4" />
                <span>
                  <strong className="block text-xs">{p.label}</strong>
                  <span className="text-[10px] text-slate-500">
                    {p.state} · {p.explanation}
                  </span>
                </span>
              </button>
            ))}
          </section>
          <section className="rounded-xl border dark:border-white/10">
            <Title text="Related Orders" />
            {snapshot.orders.map((o) => (
              <button
                key={o.id}
                onClick={() =>
                  go({
                    focus: "orders",
                    orderId: o.id,
                    drawer: { kind: "related-order", recordId: o.id },
                    drawerId: null,
                  })
                }
                className="grid w-full grid-cols-[1fr_auto] border-b p-4 text-left dark:border-white/10"
              >
                <span>
                  <strong className="text-xs">{o.number}</strong>
                  <span className="block text-[10px] text-slate-500">
                    {o.date} · {o.status} · {o.offerName}
                  </span>
                </span>
                <span className="text-right text-xs">
                  <strong>{o.amountAvailable === false ? "Unavailable" : formatObservedMoney(o.amount, o.currency)}</strong>
                  <span className="block">
                    {o.profit === null ? "Profit not available" : money(o.profit)}
                  </span>
                </span>
              </button>
            ))}
            <button
              onClick={() =>
                router.push(
                  withDevelopmentIdentity(withExplorerReadMode(PRODUCTION_ROUTES.orders({ orderId: snapshot.orders[0]?.id || null, customerId: snapshot.customer.id, focus: "timeline" }), readMode), session.identity.id),
                )
              }
              className="p-4 text-xs font-semibold"
            >
              Open production Orders →
            </button>
          </section>
        </div>
        <section className="mx-5 mb-5 rounded-xl border p-4 dark:border-white/10">
          <Title text="Related Offers" />
          {!snapshot.offers.length ? <p className="px-5 py-4 text-sm text-slate-400">No established Offer relationship returned. Products and order-reported marketing fields remain separate.</p> : null}
            {snapshot.offers.map((o) => (
            <button
              key={o.id}
              onClick={() =>
                router.push(
                  withDevelopmentIdentity(PRODUCTION_ROUTES.offers({ offerId: o.id, focus: "summary" }), session.identity.id),
                )
              }
              className="m-2 rounded-lg border px-3 py-2 text-xs font-semibold"
            >
              {o.name} · {o.firstTouch}
            </button>
          ))}
        </section>
        </>
        )}
      </RecordDetails>
    </RecordWorkspace>
  );
}
function CustomerList({
  customers,
  selected,
  emptyQuery,
  filter,
  setFilter,
  select,
  mobile,
  close,
  navigation,
}: {
  customers: CustomerSummary[];
  selected: string;
  emptyQuery: string;
  filter: CustomerListFilter;
  setFilter: (f: CustomerListFilter) => void;
  select: (id: string) => void;
  mobile: boolean;
  close: () => void;
  navigation: RecordNavigation;
}) {
  const dialog = useRecordListDialog(mobile, close);
  return (
    <aside ref={dialog} aria-label="Customer navigation" role={mobile ? "dialog" : undefined} aria-modal={mobile || undefined} onKeyDown={(event) => { if (event.key === "Escape" && mobile) close(); }}
      className={`${mobile ? "fixed inset-0 z-40 flex w-full" : "hidden w-[280px] lg:flex"} min-h-0 shrink-0 flex-col border-r border-white/10 bg-[#0b0e14] text-slate-100`}
    >
      <div className="flex shrink-0 justify-between border-b p-4">
        <div>
          <h2 className="font-semibold">Customers</h2>
          <p className="text-[10px] text-slate-500">
            {emptyQuery ? `${customers.length} result${customers.length === 1 ? "" : "s"}` : `${customers.length} accessible`}
          </p>
        </div>
        {mobile ? (
          <button aria-label="Close customer list" onClick={close}>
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
            aria-label="Search Customers"
            placeholder="Search Customers"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
          />
        </label>
        <div className="mt-2 flex gap-1">
          {[
            ["All", "all"],
            ["Repeat", "repeat"],
          ].map(([l, s]) => (
            <button
              key={l}
              onClick={() =>
                setFilter({
                  ...filter,
                  state: s as CustomerListFilter["state"],
                })
              }
              className="rounded-full border px-2 py-1 text-[9px]"
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <RecordListBody navigation={navigation} label="Customers list">
        {!customers.length && emptyQuery ? (
          <div className="m-3 rounded-lg border border-dashed p-3 text-xs text-slate-500" role="status">
            <p className="font-medium text-slate-700 dark:text-slate-200">No customers found for {emptyQuery}</p>
            <p className="mt-1">Try a different name, email, phone, order ID, or transaction ID.</p>
          </div>
        ) : null}
        {customers.map((c) => (
          <button
            key={c.id}
            onClick={() => select(c.id)}
            aria-pressed={selected === c.id}
            className={`w-full border-b p-4 text-left ${selected === c.id ? "border-l-4 border-l-slate-950 bg-slate-50 dark:border-l-white dark:bg-white/10" : ""}`}
          >
            <span className="flex justify-between">
              <strong className="text-xs">{c.name}</strong>
              <strong className="text-xs">{c.profitAvailable === false ? "—" : money(c.profit)}</strong>
            </span>
            <p className="mt-1 text-[10px] text-slate-500">Last activity · {c.lastActivity}</p>
            <p className="mt-1 text-[10px]">
              {c.status} · Evidence {c.trackingHealth}
            </p>
            <p className="mt-1 truncate text-[9px] text-slate-400">
              {c.journeyPreview}
            </p>
          </button>
        ))}
      </RecordListBody>
    </aside>
  );
}
const Title = ({ text }: { text: string }) => (
  <h2 className="border-b px-5 py-4 text-sm font-semibold">{text}</h2>
);
const State = ({ title, detail }: { title: string; detail?: string }) => (
  <div className="rounded-2xl border border-white/10 bg-white/[.035] p-8 text-slate-100">
    <h2 className="font-semibold">{title}</h2>
    {detail ? <p className="mt-2 text-sm text-slate-500">{detail}</p> : null}
  </div>
);
