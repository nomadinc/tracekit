import type { TraceKitSessionContext } from "./persistent-types";
import type { Permission } from "./permissions";
import type { ExplorerReadScope, ExplorerReadMode } from "../../../shared/explorer-read-scope";
export type { ExplorerReadScope, ExplorerReadMode };

/** Organization membership and unscoped read authority are separate from context access. */
export function canReadLegacyOrganization(session: TraceKitSessionContext, permissions: readonly Permission[]) {
  const org = session.activeOrganization?.id;
  return Boolean(org && session.membership.organizationId === org && !session.assurance?.impersonated &&
    session.availableOrganizations.some(o => o.id === org) && permissions.every(p => session.effectivePermissions.includes(p)) &&
    !session.permissionOverrides?.some(o => (o.organizationId == null || o.organizationId === org) && permissions.includes(o.capability) &&
      (o.effect === "deny" || o.resourceType != null || o.resourceId != null)));
}
export function sessionExplorerScope(session: TraceKitSessionContext, params = new URLSearchParams(), permissions: readonly Permission[] = []): ExplorerReadScope | null {
  const organizationId = session.activeOrganization?.id;
  if (!organizationId) return null;
  const legacyHint = !params.has("scope_mode") && !["organization_id","organizationId","business_context_id","businessContextId","context_id","contextId"].some(k=>params.has(k)) &&
    ["workspace_id","workspaceId"].some(k=>params.get(k)===organizationId);
  const mode = params.get("scope_mode") || (legacyHint ? "legacy_organization" : "business_context");
  if (mode === "legacy_organization") return canReadLegacyOrganization(session, permissions) ? {organizationId,businessContextId:null,mode} : null;
  if (mode !== "business_context") return null;
  const businessContextId = session.activeBusinessContextId;
  if (!businessContextId || !session.accessibleBusinessContexts?.some(c=>c.id===businessContextId&&c.organizationId===organizationId)) return null;
  return {organizationId,businessContextId};
}
export function explorerHintsMatch(params: URLSearchParams, scope: ExplorerReadScope) {
  const orgKeys=["organization_id","organizationId"], contextKeys=["business_context_id","businessContextId","context_id","contextId"], workspaceKeys=["workspace_id","workspaceId"];
  for (const key of [...orgKeys,...contextKeys,...workspaceKeys,"scope_mode"]) {
    const values=params.getAll(key); if(values.length>1)return false;
    const expected=orgKeys.includes(key)?scope.organizationId:workspaceKeys.includes(key)?(scope.mode==="legacy_organization"?scope.organizationId:scope.businessContextId):key==="scope_mode"?(scope.mode||"business_context"):scope.businessContextId;
    if(values.some(v=>v!==expected))return false;
  }
  return !params.has("scope_membership_id") && !params.has("scope_user_id");
}
export function explorerClientReadScope(scope: {organizationId:string|null;businessContextId:string|null;readMode?:ExplorerReadMode}): ExplorerReadScope {
  return {organizationId:scope.organizationId!,businessContextId:scope.readMode==="legacy_organization"?null:scope.businessContextId,mode:scope.readMode};
}
export function explorerClientParams(scope: {organizationId:string|null;businessContextId:string|null;workspaceId:string;readMode?:ExplorerReadMode}) {
  const legacy=scope.readMode==="legacy_organization";
  const params=new URLSearchParams({organization_id:scope.organizationId||"",workspace_id:legacy?scope.organizationId||"":scope.workspaceId});
  if(legacy)params.set("scope_mode","legacy_organization");else params.set("business_context_id",scope.businessContextId||"");
  return params;
}
export function withExplorerReadMode(href:string,mode?:ExplorerReadMode) {
  if(mode!=="legacy_organization")return href;
  const url=new URL(href,"http://tracekit.internal");url.searchParams.set("scope_mode",mode);return url.pathname+url.search;
}
export { assertExplorerReadBody } from "../../../shared/explorer-read-scope";
