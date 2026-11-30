import type { IdentitySession } from '../identity/types';

/** Nonsecret ownership binding, never server authorization evidence. */
export function profitabilityOwnerKey(session: IdentitySession): string | null {
  const identity = session.identity, membership = identity?.membership;
  if (!session.authenticated || session.developmentOnly || !identity?.id || !membership?.id || !membership.accountId || !session.activeOrganizationId || !session.activeBusinessContextId) return null;
  return JSON.stringify([identity.id, membership.id, membership.accountId, session.activeOrganizationId,
    session.activeBusinessContextId, Boolean(session.adminClientView), membership.role,
    (membership.grants || []).slice().sort(), (membership.denials || []).slice().sort()]);
}
