import { isMembershipEffective } from "./persistent-authorization";
import type { TraceKitSessionContext } from "./persistent-types";

/** The resolver sets the assurance only after checking the signed selection and persisted platform authority. */
export function adminSupportReadKey(session: TraceKitSessionContext): string | null {
  const org = session.activeOrganization;
  const context = session.activeBusinessContextId;
  const membership = session.membership;
  if (!org || !context || !session.assurance?.impersonated ||
      session.assurance.verifiedAdminViewOrganizationId !== org.id ||
      session.user.status !== "active" || !isMembershipEffective(membership) ||
      !membership.accountId || membership.organizationId ||
      (membership.role !== "platform-owner" && membership.role !== "platform-admin") ||
      !session.effectivePermissions.includes("admin.impersonate") ||
      org.accountId !== session.activeAccount.id ||
      !session.availableOrganizations.some(candidate => candidate.id === org.id && candidate.accountId === org.accountId) ||
      !session.accessibleBusinessContexts.some(candidate => candidate.id === context && candidate.organizationId === org.id)) return null;
  return JSON.stringify([session.user.id, session.externalWorkosUserId, membership.id, membership.accountId,
    membership.role, org.accountId, org.id, context, [...session.effectivePermissions].sort(), session.permissionOverrides]);
}

export async function adminSupportReadStillCurrent(
  key: string, resolve: () => Promise<{kind: string; session?: TraceKitSessionContext}>,
): Promise<boolean> {
  const current = await resolve();
  return current.kind === "authenticated" && Boolean(current.session && adminSupportReadKey(current.session) === key);
}
