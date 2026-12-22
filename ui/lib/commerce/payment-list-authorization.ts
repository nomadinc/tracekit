import { requireOrganizationAccess, requirePermission, AuthorizationDeniedError } from "../identity/authorization-gateway";
import type { TraceKitSessionContext } from "../identity/persistent-types";
type Row = Record<string, unknown>;
type Request = (path: string, init?: RequestInit) => Promise<Row[]>;
/** Filter before summary hydration or serialization. Legacy paths without the
 * new payment context contract retain their existing organization scope. */
export async function authorizedPaymentConnectionRows(session: TraceKitSessionContext, rows: Row[], request: Request): Promise<Row[]> {
  requirePermission(session, "connectors.view");
  if (!session.activeOrganization || session.assurance.impersonated) throw new AuthorizationDeniedError();
  const org = requireOrganizationAccess(session, session.activeOrganization.id);
  if (org.accountId !== session.activeAccount.id) throw new AuthorizationDeniedError();
  const payment = (r: Row) => ["paypal", "nmi", "stripe"].includes(String(r.provider)) && String((r.metadata as Row | undefined)?.payment_onboarding_version) === "1";
  const accessible = new Set(session.accessibleBusinessContexts.filter(c => c.organizationId === org.id).map(c => c.id));
  const allowed = new Set<string>();
  // Bounded batches keep PostgREST URLs finite; include all accounts so a mixed
  // or ambiguous destination cannot be hidden by filtering only the good row.
  const candidates = rows.filter(r => payment(r) && r.organization_id === org.id && r.account_id === org.accountId);
  for (let i = 0; i < candidates.length; i += 50) {
    const batch = candidates.slice(i, i + 50);
    const accounts = await request(`commerce_provider_accounts?organization_id=eq.${encodeURIComponent(org.id)}&connection_id=in.(${batch.map(r => encodeURIComponent(String(r.id))).join(",")})&select=connection_id,organization_id,metadata`);
    for (const row of batch) {
      const owned = accounts.filter(a => a.connection_id === row.id && a.organization_id === org.id);
      const context = owned[0]?.metadata as Row | undefined;
      if (owned.length === 1 && typeof context?.payment_context_id === "string" && accessible.has(context.payment_context_id)) allowed.add(String(row.id));
    }
  }
  return rows.filter(r => r.organization_id === org.id && (!payment(r) || allowed.has(String(r.id))));
}
export async function listAuthorizedPaymentConnections(session: TraceKitSessionContext, request: Request): Promise<Row[]> {
  requirePermission(session, "connectors.view");
  if (!session.activeOrganization) throw new AuthorizationDeniedError();
  const rows = await request(`commerce_provider_connections?organization_id=eq.${encodeURIComponent(session.activeOrganization.id)}&provider=in.(paypal,nmi,stripe)&metadata->>payment_onboarding_version=eq.1&select=id,organization_id,account_id,metadata,provider,display_name,status,capabilities,last_error_code`);
  const authorized = await authorizedPaymentConnectionRows(session, rows, request);
  return authorized.map(({ id, provider, display_name, status, capabilities, last_error_code }) => ({ id, provider, display_name, status, capabilities, last_error_code }));
}
