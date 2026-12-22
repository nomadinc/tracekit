"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useIdentity } from "../identity/identity-provider";
import { hasPermission } from "../../lib/identity/authorization";

type Provider = "paypal" | "nmi" | "stripe";
type Connection = { id: string; provider: string; display_name: string };
export function PaymentProvidersPanel({ initialProvider = null }: { initialProvider?: Provider | null } = {}) {
  const { session, businessContexts } = useIdentity();
  const router = useRouter();
  const [provider, setProvider] = useState<Provider | null>(initialProvider), [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false), [connections, setConnections] = useState<Connection[]>([]);
  const [connectionsOrganizationId, setConnectionsOrganizationId] = useState<string | null>(null);
  const [listState, setListState] = useState<"loading" | "loaded" | "unavailable">("loading");
  const [listRetry, setListRetry] = useState(0);
  const [details, setDetails] = useState<Record<string, any>>({});
  const requestId = useRef<string | null>(null);
  const canManage = hasPermission(session.identity, "connectors.manage");
  useEffect(() => {
    let active = true;
    setDetails({}); setListState("loading");
    fetch("/api/commerce/payment-providers", { cache: "no-store" }).then(response => response.json()).then(result => { if (!active) return; if (result.ok && Array.isArray(result.connections)) { setConnections(result.connections); setConnectionsOrganizationId(session.activeOrganizationId); setListState("loaded"); } else setListState("unavailable"); }).catch(() => { if (active) setListState("unavailable"); });
    return () => { active = false; };
  }, [session.activeOrganizationId, listRetry]);
  async function inspect(id: string) {
    const response = await fetch(`/api/commerce/payment-providers/${encodeURIComponent(id)}`, { cache: "no-store" });
    const result = await response.json();
    if (result.ok) setDetails(previous => ({ ...previous, [id]: result }));
    else setMessage("Connection details are unavailable for this workspace.");
  }
  async function manage(id: string, contextId: string, action: string) {
    try {
      const response = await fetch(`/api/commerce/payment-providers/${encodeURIComponent(id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ businessContextId: contextId, action }) });
      if (!response.ok) { setMessage("This action is held by the workspace's controls or permissions."); return; }
      await inspect(id); router.refresh();
    } catch { setMessage("The connection service could not be reached."); }
  }
  async function correctNmiClaim(event: React.FormEvent<HTMLFormElement>, connectionId: string, contextId: string) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/commerce/payment-providers/${encodeURIComponent(connectionId)}`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_nmi_claim", businessContextId: contextId, claimedGatewayId: form.get("claimedGatewayId"), merchantOwnershipConfirmed: form.get("confirmClaim") === "on" }) });
      if (!response.ok) { setMessage("The Gateway ID claim could not be corrected. Check permissions and existing account bindings."); return; }
      setMessage("Gateway ID claim corrected. Account verification is still pending; financial totals are unchanged."); await inspect(connectionId);
    } catch { setMessage("The connection service could not be reached."); }
  }
  async function linkCanonical(event: React.FormEvent<HTMLFormElement>, connectionId: string, contextId: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/commerce/payment-providers/${encodeURIComponent(connectionId)}`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "link_canonical_event", businessContextId: contextId, observationId: form.get("observationId"), canonicalEventId: form.get("canonicalEventId"), reason: form.get("reason") }) });
      if (!response.ok) { setMessage("Reconciliation held: the canonical event must match the verified processor account, immutable transaction reference, amount, currency and workspace."); return; }
      setMessage("Evidence linked to the existing financial event. No additional revenue or expense was booked."); await inspect(connectionId);
    } catch { setMessage("The reconciliation service could not be reached."); }
  }
  async function connect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!provider) return;
    setBusy(true); setMessage("");
    const form = new FormData(event.currentTarget);
    requestId.current ||= crypto.randomUUID();
    const secret = provider === "paypal" ? JSON.stringify({ clientId: form.get("clientId"), clientSecret: form.get("secret") }) : provider === "nmi" ? JSON.stringify({ securityKey: form.get("secret"), baseUrl: form.get("baseUrl") }) : String(form.get("secret"));
    try {
      const response = await fetch("/api/commerce/payment-providers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider,
        environment: form.get("environment"), displayName: form.get("displayName"), externalAccountId: form.get("externalAccountId"),
        businessContextId: form.get("businessContextId"), importFrom: form.get("importFrom"), setupRequestId: requestId.current, secret, ...(provider === "nmi" ? { assuranceMode: "credential_scoped", merchantOwnershipConfirmed: form.get("merchantOwnershipConfirmed") === "on" } : {}) }) });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        const messages: Record<string, string> = { restricted_key_required: "Use a Stripe restricted read API key.", account_identity_mismatch: "Stripe returned a different merchant account ID.", grant_required_read_permissions: "Grant the required Stripe reporting read permissions.", rotate_or_reauthorize_key: "Stripe rejected this key. Replace or reauthorize it.", stripe_key_environment_mismatch: "Use the Stripe key for the selected live or sandbox environment.", nmi_merchant_confirmation_required: "Confirm your authority and the Gateway ID from the merchant portal. This enables credential-scoped reads; merchant verification remains pending.", nmi_merchant_identity_unavailable: "NMI did not return a verifiable merchant ID. This account is held; its key was not saved.", paypal_merchant_identity_unavailable: "PayPal account identity could not be verified. Check reporting permissions.", paypal_merchant_identity_mismatch: "PayPal returned a different merchant account ID.", payment_connection_unavailable: "TraceKit could not connect this account. Check permissions and account ownership." };
        setMessage(messages[String(result.code)] || "Account verification did not complete. Check the credentials and account ID."); return;
      }
      requestId.current = null; setProvider(null); setMessage("Account connected. Initial import and automatic sync remain subject to the workspace's existing controls."); router.refresh();
      setConnectionsOrganizationId(session.activeOrganizationId);
      setConnections(previous => previous.some(item => item.id === result.connectionId) ? previous : [...previous, { id: result.connectionId, provider, display_name: String(form.get("displayName")) }]);
    } catch { setMessage("The connection service could not be reached. Retry with the same account details."); }
    finally { setBusy(false); }
  }
  return <section className="mt-8 rounded-2xl border border-white/10 bg-white/[.035] p-5" aria-label="Payment providers">
    <h2 className="text-lg font-semibold">Payment providers</h2>
    <p className="mt-2 text-xs text-slate-400">Connect merchant accounts for financial reconciliation. Your sales source remains authoritative. Unsupported financial coverage stays unavailable.</p>
    {canManage ? <div className="mt-4 flex flex-wrap gap-3">{(["paypal", "nmi", "stripe"] as Provider[]).map(value => <button type="button" key={value} className="rounded-lg border border-white/20 px-3 py-2 text-sm" onClick={() => { setProvider(value); requestId.current = null; setMessage(""); }}>Connect {value === "paypal" ? "PayPal" : value.toUpperCase()}</button>)}</div> : null}
    {provider ? <form onSubmit={connect} className="mt-4 grid max-w-xl gap-3 text-sm">
      <label>Account label<input name="displayName" required maxLength={120} className="input" /></label>
      <label>Environment<select name="environment" className="input"><option value="live">Live</option><option value="sandbox">Sandbox</option></select></label>
      <label>Merchant account ID<input name="externalAccountId" required maxLength={200} className="input" /></label>
      <label>Workspace<select name="businessContextId" required defaultValue={session.activeBusinessContextId || ""} className="input"><option value="">Choose workspace</option>{businessContexts.filter(context => context.organizationId === session.activeOrganizationId).map(context => <option key={context.id} value={context.id}>{context.name}</option>)}</select></label>
      <label>Import from<input name="importFrom" type="date" required min="2000-01-01" max={new Date().toISOString().slice(0, 10)} defaultValue={new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)} className="input" /></label>
      {provider === "paypal" ? <label>PayPal Client ID<input name="clientId" required autoComplete="off" className="input" /></label> : null}
      {provider === "nmi" ? <label>Gateway endpoint<select name="baseUrl" className="input"><option value="https://secure.networkmerchants.com">NMI live</option><option value="https://secure.nmi.com">NMI secure</option><option value="https://sandbox.nmi.com">NMI sandbox</option></select></label> : null}
      <label>{provider === "paypal" ? "Client secret" : provider === "stripe" ? "Restricted read API key" : "Security key"}<input name="secret" type="password" autoComplete="new-password" required className="input" /></label>
      {provider === "nmi" ? <label className="text-xs"><input type="checkbox" name="merchantOwnershipConfirmed" required /> I am authorized to connect this merchant&apos;s private Query key and have copied its Gateway ID from the merchant portal. This connects read access; account verification is still required before these records can affect financial totals.</label> : null}
      <p className="text-xs text-slate-400">One merchant account per connection. Add more accounts with Connect. Secrets are encrypted and never returned.</p>
      <div className="flex gap-3"><button disabled={busy} className="rounded-lg bg-white px-4 py-2 text-slate-950">{busy ? "Verifying…" : "Verify and connect"}</button><button type="button" onClick={() => setProvider(null)}>Cancel</button></div>
    </form> : null}
    {listState === "loading" ? <p role="status" className="mt-3 text-xs">Loading payment connections…</p> : null}
    {listState === "unavailable" ? <p role="alert" className="mt-3 text-xs">Payment connections could not be loaded. This does not mean there are no accounts. <button type="button" className="underline" onClick={() => setListRetry(value => value + 1)}>Retry connections</button></p> : null}
    {message ? <p role="status" className="mt-3 text-sm text-amber-200">{message}</p> : null}
    <div className="mt-4 space-y-3">{(connectionsOrganizationId === session.activeOrganizationId ? connections : []).map(connection => { const detail = details[connection.id], health = detail?.health; return <article key={connection.id} className="rounded-xl border border-white/10 p-3">
      <button type="button" onClick={() => inspect(connection.id)} className="text-sm underline">{connection.display_name} · {connection.provider}</button>
      {health ? <>{connection.provider === "nmi" && detail.ownershipState !== "merchant_verified" ? <p className="mt-2 text-xs text-amber-200">{health.connected ? "Read access connected." : "Read access unavailable."} Claimed Gateway ID: {detail.claimedMerchantGatewayId}. Merchant identity: UNVERIFIED. Imported records require review and do not change financial totals. To replace a key, disconnect this access connection and connect the new key; merchant continuity is not assumed.</p> : null}<p className="mt-2 text-xs">Connected: {health.connected ? "Yes" : "No"} · Initial import complete: {health.initialImportComplete ? "Yes" : "Pending"} · Automatic sync: {health.automaticSyncEnabled ? "Enabled" : "Held"} · Dashboard ready: {health.dashboardReady ? "Yes" : "Pending qualification"}</p>
        {detail.providerReportingDelay === "up_to_3_hours" ? <p className="mt-1 text-xs">PayPal reporting can lag by up to three hours. Initial import stays pending until a successful sweep after that delay; automatic synchronization can remain enabled.</p> : null}
        {canManage && connection.provider === "nmi" && detail.ownershipState === "credential_scoped" ? <form className="mt-2 grid gap-2 text-xs" onSubmit={event => correctNmiClaim(event, connection.id, detail.businessContextId)}>
          <label>Gateway ID from merchant portal<input name="claimedGatewayId" required defaultValue={detail.claimedMerchantGatewayId || ""} className="input" /></label>
          <label><input type="checkbox" name="confirmClaim" required /> I confirm this ID came from the merchant portal. Verification remains pending.</label><button className="underline">Correct Gateway ID</button>
        </form> : null}
        <p className="mt-1 text-xs">Unavailable: {health.unavailable.join(", ") || "Economic dashboard projection"}. {health.errorCode ? `Sync needs attention: ${health.errorCode}` : ""}</p>
        <p className="mt-1 text-xs text-slate-400">Reconciliation evidence only; no sales revenue is recognized here.</p>
        {canManage ? <div className="mt-2 flex gap-3 text-xs">{["pause", "resume", "retry", "disconnect"].map(action => <button type="button" key={action} className="underline" onClick={() => manage(connection.id, detail.businessContextId, action)}>{action}</button>)}</div> : null}
        {detail.observations.length ? <table className="mt-3 w-full text-left text-xs"><thead><tr><th>Observation ID / event</th><th>Amount</th><th>Qualification</th></tr></thead><tbody>{detail.observations.map((row: Record<string, any>) => <tr key={row.source_event_id}><td>{row.id}<br />{row.event_type}</td><td>{row.amount ?? "Unknown"} {row.currency}</td><td>{row.qualification}</td></tr>)}</tbody></table> : null}
        {detail.ownershipState !== "credential_scoped" && session.identity && hasPermission(session.identity, "financials.reconcile") ? <form className="mt-3 grid gap-2 text-xs" onSubmit={event => linkCanonical(event, connection.id, detail.businessContextId)}>
          <p>Link corroborating evidence to an existing canonical financial event. Exact processor account and immutable event lineage are required; amount or date alone cannot establish a match.</p>
          <label>Observation ID<input name="observationId" required className="input" /></label><label>Existing canonical financial event ID<input name="canonicalEventId" required className="input" /></label>
          <label>Reconciliation reason<input name="reason" required maxLength={1000} className="input" /></label><button className="underline">Confirm canonical event link</button>
        </form> : null}
        {detail.canonicalReportingStatus === "unavailable" ? <p className="mt-2 text-xs">Canonical reconciliation links are unavailable. Connection and ingestion status remain independent.</p> : null}
        {detail.canonicalFinancialEvents?.length ? <div className="mt-3 text-xs"><p>Linked canonical financial events (already counted by existing financial reports):</p>{detail.canonicalFinancialEvents.map((row: Record<string, any>) => <p key={row.observation_id}>{row.canonical_event_id} · {row.ledger_type} · {row.amount} {row.currency}</p>)}</div> : null}</> : null}
    </article>; })}</div>
  </section>;
}
