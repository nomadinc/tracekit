/** Read-only onboarding verification. Provider secrets and event payloads never leave this function. */
type RequestRows = (path: string, init?: RequestInit) => Promise<Record<string, unknown>[]>;
type Scope = { accountId: string; organizationId: string };
export async function verifyNext29WebhookOwnership(input: {
  request: RequestRows; scope: Scope; connectionId: string; providerAccountId: string;
  credential: { store: string; accessToken: string; apiVersion: string }; fetchImpl?: typeof fetch;
}) {
  const unavailable = () => new Error("29Next webhook destination ownership could not be verified.");
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(input.credential.store)) throw unavailable();
  const eq = encodeURIComponent;
  const connections = await input.request(`commerce_provider_connections?id=eq.${eq(input.connectionId)}&account_id=eq.${eq(input.scope.accountId)}&organization_id=eq.${eq(input.scope.organizationId)}&provider=eq.next29&status=eq.connected&select=id,account_id,organization_id,provider,status&limit=2`);
  const c = connections[0];
  if (connections.length !== 1 || c.id !== input.connectionId || c.account_id !== input.scope.accountId || c.organization_id !== input.scope.organizationId || c.provider !== "next29" || c.status !== "connected") throw unavailable();
  const accounts = await input.request(`commerce_provider_accounts?id=eq.${eq(input.providerAccountId)}&connection_id=eq.${eq(input.connectionId)}&organization_id=eq.${eq(input.scope.organizationId)}&status=eq.active&select=id,connection_id,organization_id,status,provider_account_external_id&limit=2`);
  const a = accounts[0];
  if (accounts.length !== 1 || a.id !== input.providerAccountId || a.connection_id !== input.connectionId || a.organization_id !== input.scope.organizationId || a.status !== "active" || a.provider_account_external_id !== input.credential.store) throw unavailable();
  const expectedUrl = `https://app.trace-kit.io/api/next29/webhook/${input.connectionId}`;
  const base = new URL(`https://${input.credential.store}.29next.store/api/admin/webhooks/`);
  let next: URL | null = base;
  const seen = new Set<string>(), matched: { active: boolean }[] = [];
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 12_000);
  try {
    while (next) {
      if (seen.size >= 10 || seen.has(next.href) || next.origin !== base.origin || next.pathname !== base.pathname || next.username || next.password || next.hash) throw unavailable();
      seen.add(next.href);
      const r: Response = await (input.fetchImpl || fetch)(next.href, { method: "GET", redirect: "error", cache: "no-store", signal: timeout.signal,
        headers: { Authorization: `Bearer ${input.credential.accessToken}`, "X-29Next-Api-Version": input.credential.apiVersion, Accept: "application/json" } });
      if (!r.ok) throw unavailable();
      const body: { results?: unknown; next?: unknown } = await r.json();
      if (!body || !Array.isArray(body.results) || !(body.next === null || body.next === undefined || typeof body.next === "string")) throw unavailable();
      for (const h of body.results) {
        if (!h || typeof h.target !== "string" || !Array.isArray(h.events) || !h.events.every((e: unknown) => typeof e === "string") || typeof h.active !== "boolean") throw unavailable();
        let url: URL;
        try { url = new URL(h.target); } catch { throw unavailable(); }
        // Inspect all TraceKit destinations, including stale inactive registrations and immutable hosts.
        const isTraceKit = url.hostname === "app.trace-kit.io" || url.hostname === "tracekit-eta.vercel.app" || /^tracekit-[a-z0-9-]+-tracekit\.vercel\.app$/.test(url.hostname) || url.pathname.startsWith("/api/next29/webhook/");
        if (!isTraceKit) continue;
        if (h.target !== expectedUrl || !h.events.includes("order.created") || h.events.some((e: string) => e !== "order.created")) throw unavailable();
        matched.push({ active: h.active });
      }
      if (matched.length > 1) throw unavailable();
      next = typeof body.next === "string" && body.next ? new URL(body.next, base) : null;
    }
    return { expectedUrl, state: matched.length === 0 ? "not_configured" : matched[0].active ? "active" : "inactive", registrationVerified: matched.length === 1 };
  } catch { throw unavailable(); }
  finally { clearTimeout(timer); }
}
