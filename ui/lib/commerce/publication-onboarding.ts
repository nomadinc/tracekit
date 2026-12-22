import { AuthorizationDeniedError, requireOrganizationAccess, requirePermission } from "../identity/authorization-gateway";
import type { TraceKitSessionContext } from "../identity/persistent-types";

export type PublicationOnboarding = {
  organizationId: string; accountId: string; businessContextId: string;
  actorId: string; identityId: string; membershipId: string; correlationId: string;
  requestId: string; importFrom: string;
  financialPurpose: "sales" | "fulfillment" | null;
};

/** A visible, explicit workspace/import selection; never infer ownership from a store or email. */
export function publicationOnboardingScope(session: TraceKitSessionContext, input: {
  businessContextId: unknown; importFrom: unknown; requestId: string; financialPurpose?: unknown;
}, now = Date.now()): PublicationOnboarding {
  requirePermission(session, "connectors.manage");
  if (session.assurance.impersonated || !session.activeOrganization) throw new AuthorizationDeniedError();
  const org = requireOrganizationAccess(session, session.activeOrganization.id);
  const context = session.accessibleBusinessContexts.find(c => c.id === input.businessContextId && c.organizationId === org.id);
  if (!context || org.accountId !== session.activeAccount.id || !session.externalWorkosUserId) throw new AuthorizationDeniedError();
  if (typeof input.importFrom !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.importFrom)) throw new Error("Choose an initial import start date.");
  const importFrom = `${input.importFrom}T00:00:00.000Z`;
  const epoch = Date.parse(importFrom);
  const financialPurpose=input.financialPurpose == null || input.financialPurpose === "" ? null : input.financialPurpose;
  if(financialPurpose!==null && financialPurpose!=="sales" && financialPurpose!=="fulfillment")throw new Error("Choose an explicit financial-source role.");
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString() !== importFrom || epoch < Date.parse("2000-01-01T00:00:00Z") || epoch > now) throw new Error("Choose a valid import start date that is not in the future.");
  return { organizationId: org.id, accountId: session.activeAccount.id, businessContextId: context.id,
    actorId: session.user.id, identityId: session.externalWorkosUserId, membershipId: session.membership.id,
    correlationId: session.correlationId, requestId: input.requestId, importFrom, financialPurpose };
}

export async function bindVerifiedPublication(
  request: (path: string, init?: RequestInit) => Promise<Record<string, unknown>[]>,
  scope: PublicationOnboarding, connectionId: string, providerAccountId: string, runtimeRevision: string,
) {
  if (!/^[0-9a-f]{40}$/.test(runtimeRevision)) throw new Error("Publication runtime is not approved.");
  const rows = await request("rpc/tracekit_onboard_commerce_publication", { method: "POST", body: JSON.stringify({
    p_actor: scope.actorId, p_identity: scope.identityId, p_membership: scope.membershipId,
    p_organization: scope.organizationId, p_context: scope.businessContextId,
    p_connection: connectionId, p_provider_account: providerAccountId,
    p_request: scope.requestId, p_import_from: scope.importFrom,
    p_runtime_revision: runtimeRevision, p_correlation: scope.correlationId,
    p_financial_purpose:scope.financialPurpose,
  }) });
  const result = rows[0];
  if (!result || result.business_context_id !== scope.businessContextId || result.connection_id !== connectionId || result.provider_account_id !== providerAccountId) throw new Error("Publication onboarding acknowledgement unavailable.");
  return result;
}
