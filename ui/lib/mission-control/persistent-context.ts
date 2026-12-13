import { adminSupportReadKey } from "../identity/admin-support-read";
import { AuthorizationDeniedError, requirePermission, requireOrganizationAccess } from "../identity/authorization-gateway";
import type { TraceKitSessionContext } from "../identity/persistent-types";

export class MissionControlScopeDeniedError extends Error {
  constructor(message:string){super(message);Object.setPrototypeOf(this,new.target.prototype);}
}
export function isMissionControlScopeDenied(error:unknown){
  return error instanceof MissionControlScopeDeniedError || error instanceof AuthorizationDeniedError;
}

export function authorizedMissionControlContext(session: TraceKitSessionContext) {
  requirePermission(session, "organizations.view");
  const organization = session.activeOrganization;
  if (!organization) return null;
  requireOrganizationAccess(session, organization.id);
  const context = session.accessibleBusinessContexts.find((candidate) =>
    candidate.id === session.activeBusinessContextId && candidate.organizationId === organization.id,
  );
  return context ? { organization, context } : null;
}

export function requireMissionControlFinancialAccess(
  session: TraceKitSessionContext,
  mode: "business_context" | "authorized_organization_portfolio",
) {
  const access = authorizedMissionControlContext(session);
  const verifiedAdminView = adminSupportReadKey(session) !== null;
  if (!access || access.organization.accountId !== session.activeAccount.id ||
      (!verifiedAdminView && session.membership.accountId !== null && session.membership.accountId !== session.activeAccount.id)) {
    throw new MissionControlScopeDeniedError("Scope unavailable");
  }
  const { organization, context } = access;
  const capabilities = ["financials.view", "orders.view_financials", "orders.view"] as const;
  const applicable = session.permissionOverrides.filter(override =>
    override.organizationId == null || override.organizationId === organization.id
  );
  if (applicable.some(override =>
    override.effect === "deny" && capabilities.some(capability => capability === override.capability) &&
    !(mode === "business_context" && override.resourceType === "business_context" &&
      override.resourceId != null && override.resourceId !== context.id)
  )) throw new MissionControlScopeDeniedError("Scope unavailable");
  if (mode === "authorized_organization_portfolio" &&
      ((!verifiedAdminView && session.membership.organizationId !== organization.id) ||
        applicable.some(override => override.resourceType != null || override.resourceId != null))) {
    throw new MissionControlScopeDeniedError("Portfolio unavailable");
  }
  const full = capabilities.every(capability => session.effectivePermissions.includes(capability)) &&
    !applicable.some(override => capabilities.some(capability => capability === override.capability) &&
      (override.resourceType != null || override.resourceId != null));
  if (verifiedAdminView && !full) throw new MissionControlScopeDeniedError("Scope unavailable");
  return { ...access, full };
}

/** Compare complete authoritative IDs, including when access lists have equal lengths. */
export async function requireMissionControlPortfolio(
  session: TraceKitSessionContext,
  organizationId: string,
  persistence: {
    request: (path: string) => Promise<Array<Record<string, unknown>>>;
    count: (path: string) => Promise<number>;
  },
) {
  const contexts = new Set(session.accessibleBusinessContexts
    .filter(context => context.organizationId === organizationId).map(context => context.id));
  const path = `tracekit_business_contexts?organization_id=eq.${encodeURIComponent(organizationId)}&status=eq.active&select=id,organization_id,status`;
  const total = await persistence.count(path);
  if (!Number.isSafeInteger(total) || total < 0 || total > 1000) throw Error("Portfolio authorization unavailable");
  if (!contexts.size || total !== contexts.size) throw new MissionControlScopeDeniedError("Portfolio unavailable");
  const rows = await persistence.request(path + "&order=id.asc&limit=1000");
  if (rows.length !== total || new Set(rows.map(row => row.id)).size !== total) throw Error("Portfolio authorization unavailable");
  if (rows.some(row => typeof row.id !== "string" || !contexts.has(row.id) ||
        row.organization_id !== organizationId || row.status !== "active")) throw new MissionControlScopeDeniedError("Portfolio unavailable");
}

/** Bind a portfolio result to the authorization under which its read started. */
export function missionControlPortfolioSnapshot(session: TraceKitSessionContext) {
  const { organization, context, full } = requireMissionControlFinancialAccess(session, "authorized_organization_portfolio");
  const contextIds = Array.from(new Set(session.accessibleBusinessContexts
    .filter(candidate => candidate.organizationId === organization.id)
    .map(candidate => candidate.id))).sort();
  return JSON.stringify([
    session.user.id, session.externalWorkosUserId, session.membership.id,
    session.membership.role, session.activeAccount.id, organization.id, context.id,
    contextIds, full, [...session.effectivePermissions].sort(), session.assurance?.impersonated, session.assurance?.verifiedAdminViewOrganizationId,
  ]);
}

export async function revalidateMissionControlPortfolio(
  initialSnapshot: string,
  resolve: () => Promise<{ kind: string; session?: TraceKitSessionContext }>,
  persistence: Parameters<typeof requireMissionControlPortfolio>[2],
) {
  const current = await resolve();
  if (current.kind !== "authenticated" || !current.session ||
      missionControlPortfolioSnapshot(current.session) !== initialSnapshot) throw new MissionControlScopeDeniedError("Portfolio unavailable");
  await requireMissionControlPortfolio(current.session, current.session.activeOrganization!.id, persistence);
}
