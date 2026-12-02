import { resolveEffectivePermissions } from '../identity/persistent-authorization';
import type { PermissionOverride, TraceKitSessionContext } from '../identity/persistent-types';

type Row = Record<string, any>;
export type FinancialPublicationIdentity =
  | { method: 'application_session' }
  | { method: 'oauth_bearer'; workosUserId: string; workosOrganizationId: string | null };
export type PublicationSnapshot = {caller: TraceKitSessionContext; portfolioComplete: boolean};
const bound = 1000;

function exactRows(rows: unknown, ids: ReadonlySet<string>, key = 'id'): Row[] | null {
  if (!Array.isArray(rows) || rows.length !== ids.size ||
      rows.some(row => !row || typeof row[key] !== 'string' || !ids.has(row[key])) ||
      new Set(rows.map(row => row[key])).size !== rows.length) return null;
  return rows;
}

const list = (ids: ReadonlySet<string>) => '(' +
  Array.from(ids, id => '"' + id.replace(/["\\]/g, '\\$&') + '"').join(',') + ')';

/** All embeds and existence probes are evaluated by one PostgREST SQL statement. */
export async function readFinancialPublicationSnapshot(caller: TraceKitSessionContext,
  request: (path:string) => Promise<Row[]>, identity: FinancialPublicationIdentity): Promise<PublicationSnapshot | null> {
  const organization = caller.activeOrganization;
  if (!organization || caller.membership.organizationId !== organization.id || caller.assurance?.impersonated) return null;
  const bearer = identity.method === 'oauth_bearer' ? identity : null;
  if (bearer && bearer.workosUserId !== caller.externalWorkosUserId) return null;
  const claimless = bearer !== null && bearer.workosOrganizationId === null;
  const competing = claimless ? ',competing:tracekit_memberships!tracekit_memberships_user_id_fkey(id)' : '';
  const visible = new Set(caller.accessibleBusinessContexts.filter(row => row.organizationId === organization.id).map(row => row.id));
  const knownOverrides = new Set(caller.permissionOverrides.map(row => row.id));
  if (!visible.size || visible.size > bound || knownOverrides.size > bound ||
      [...Array.from(visible),...Array.from(knownOverrides)].some(id => typeof id !== 'string' || !id || id.length > 128)) return null;
  const member = 'tracekit_memberships!tracekit_memberships_organization_id_fkey';
  const catalog = 'tracekit_business_contexts!tracekit_business_contexts_organization_account_fk';
  const overrides = 'tracekit_permission_overrides!tracekit_permission_overrides_membership_id_fkey';
  const access = 'tracekit_business_context_access!tracekit_business_context_access_membership_id_fkey';
  const active = 'context:tracekit_business_contexts!tracekit_business_context_access_context_fk!inner(id)';
  const query = new URLSearchParams({
    id:'eq.'+organization.id,
    select:[
      'id,status,owning_account_id,workos_organization_id',
      'owner:tracekit_accounts!tracekit_organizations_owning_account_id_fkey(id,status)',
      `contexts:${catalog}(id,organization_id,account_id,status),extra_context:${catalog}(id)`,
      `member:${member}(id,user_id,account_id,organization_id,status,effective_from,effective_until,`+
        `subject:tracekit_users!tracekit_memberships_user_id_fkey(id,workos_user_id,status${competing}),`+
        'role:tracekit_roles!tracekit_memberships_role_id_fkey(role_key),'+
        `overrides:${overrides}(id,membership_id,capability,effect,organization_id,resource_type,resource_id),extra_override:${overrides}(id),`+
        `access:${access}(id,membership_id,organization_id,business_context_id,status,${active}),extra_access:${access}(id,${active}))`,
    ].join(','),
    'contexts.status':'eq.active','contexts.id':'in.'+list(visible),
    'extra_context.status':'eq.active','extra_context.id':'not.in.'+list(visible),'extra_context.limit':'1',
    'member.id':'eq.'+caller.membership.id,
    'member.overrides.id':knownOverrides.size ? 'in.'+list(knownOverrides) : 'is.null',
    'member.extra_override.limit':'1',
    'member.access.status':'eq.active','member.extra_access.status':'eq.active',
    'member.access.context.status':'eq.active','member.extra_access.context.status':'eq.active',
    'member.access.organization_id':'eq.'+organization.id,'member.extra_access.organization_id':'eq.'+organization.id,
    'member.access.business_context_id':'in.'+list(visible),
    'member.extra_access.business_context_id':'not.in.'+list(visible),'member.extra_access.limit':'1',
  });
  if (knownOverrides.size) query.set('member.extra_override.id','not.in.'+list(knownOverrides));
  if (claimless) {
    // Both membership predicates use the database transaction clock and the
    // same inclusive-start, exclusive-end rule as isMembershipEffective.
    const other = 'member.subject.competing';
    query.set(other + '.id', 'neq.' + caller.membership.id);
    query.set(other + '.organization_id', 'not.is.null');
    query.set(other + '.status', 'eq.active');
    query.set(other + '.effective_from', 'lte.now');
    query.set(other + '.or', '(effective_until.is.null,effective_until.gt.now)');
    query.set(other + '.limit', '1');
    query.set('member.effective_from', 'lte.now');
    query.set('member.or', '(effective_until.is.null,effective_until.gt.now)');
  }
  const rows = await request('tracekit_organizations?'+query);
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const org = rows[0];
  if (org.id !== organization.id || org.status !== 'active' || org.owning_account_id !== caller.activeAccount.id ||
      org.owner?.id !== caller.activeAccount.id || org.owner?.status !== 'active' ||
      !Array.isArray(org.member) || org.member.length !== 1) return null;
  const m = org.member[0];
  if (m.id !== caller.membership.id || m.user_id !== caller.user.id || m.organization_id !== organization.id ||
      m.account_id !== caller.membership.accountId || m.subject?.id !== caller.user.id ||
      m.subject?.status !== 'active' || m.subject?.workos_user_id !== caller.externalWorkosUserId ||
      m.role?.role_key !== caller.role || m.status !== 'active' || typeof m.effective_from !== 'string') return null;
  if (bearer && (claimless
    ? !Array.isArray(m.subject.competing) || m.subject.competing.length !== 0
    : org.workos_organization_id !== bearer.workosOrganizationId)) return null;
  const catalogRows = exactRows(org.contexts,visible);
  const accessRows = exactRows(m.access,visible,'business_context_id');
  const overrideRows = exactRows(m.overrides,knownOverrides);
  if (!catalogRows || !accessRows || !overrideRows ||
      !Array.isArray(org.extra_context) || !Array.isArray(m.extra_access) || m.extra_access.length ||
      !Array.isArray(m.extra_override) || m.extra_override.length ||
      catalogRows.some(row => row.organization_id !== org.id || row.account_id !== org.owning_account_id || row.status !== 'active') ||
      accessRows.some(row => row.organization_id !== org.id || row.membership_id !== m.id || row.status !== 'active') ||
      overrideRows.some(row => row.membership_id !== m.id || typeof row.capability !== 'string' ||
        (row.effect !== 'allow' && row.effect !== 'deny')) ||
      !caller.activeBusinessContextId || !visible.has(caller.activeBusinessContextId)) return null;
  const membership = {...caller.membership,status:m.status,effectiveFrom:m.effective_from,effectiveUntil:m.effective_until};
  const permissionOverrides = overrideRows.map(row => ({id:row.id,membershipId:m.id,capability:row.capability,
    effect:row.effect,organizationId:row.organization_id,resourceType:row.resource_type,resourceId:row.resource_id})) as PermissionOverride[];
  return {portfolioComplete:org.extra_context.length === 0,caller:{
    ...caller,membership,permissionOverrides,effectivePermissions:Array.from(resolveEffectivePermissions(membership,permissionOverrides)),
    accessibleBusinessContexts:caller.accessibleBusinessContexts.filter(row => row.organizationId === org.id && visible.has(row.id)),
  }};
}
