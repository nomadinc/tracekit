import type { TraceKitSessionContext } from "./persistent-types";

export type ExplorerReadScope = { organizationId: string; businessContextId: string };
export function sessionExplorerScope(session: TraceKitSessionContext): ExplorerReadScope | null {
  const organizationId = session.activeOrganization?.id;
  const businessContextId = session.activeBusinessContextId;
  if (!organizationId || !businessContextId || !session.accessibleBusinessContexts?.some(context =>
    context.id === businessContextId && context.organizationId === organizationId)) return null;
  return { organizationId, businessContextId };
}
export function explorerHintsMatch(params: URLSearchParams, scope: ExplorerReadScope) {
  const orgKeys = ["organization_id", "organizationId"];
  const contextKeys = ["business_context_id", "businessContextId", "context_id", "contextId", "workspace_id", "workspaceId"];
  const explicit = [...orgKeys, ...contextKeys.slice(0, 4)].some(key => params.has(key));
  for (const key of [...orgKeys, ...contextKeys]) {
    const values = params.getAll(key);
    if (values.length > 1) return false;
    const expected = orgKeys.includes(key) ? scope.organizationId : scope.businessContextId;
    // Older active-client callers used workspace_id as an organization hint.
    // It can only alias this session's selected context, never choose a context.
    if (values.some(value => value !== expected && !(key.startsWith("workspace") && !explicit && value === scope.organizationId))) return false;
  }
  return true;
}
export { assertExplorerReadBody } from "../../../shared/explorer-read-scope";
