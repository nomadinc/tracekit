export type ExplorerReadMode = "business_context" | "legacy_organization";
export type ExplorerReadScope = { organizationId: string; businessContextId: string | null; mode?: ExplorerReadMode };
export function assertExplorerReadBody(body: any, scope: ExplorerReadScope) {
  const legacy = scope.mode === "legacy_organization";
  const workspace = legacy ? scope.organizationId : scope.businessContextId;
  if (!scope.organizationId || (!legacy && !scope.businessContextId) || (legacy && scope.businessContextId !== null)) throw Error("Explorer scope unavailable");
  const person = (row: any) => {
    if (!row || row.organization_id !== scope.organizationId || row.workspace_id !== workspace) throw Error("Explorer person scope unavailable");
  };
  const order = (row: any) => {
    if (!row || row.organization_id !== scope.organizationId || row.workspace_id !== workspace || row.business_context_id !== scope.businessContextId) throw Error("Explorer order scope unavailable");
  };
  if (!body || body.organization_id !== scope.organizationId || body.business_context_id !== scope.businessContextId || body.workspace_id !== workspace ||
      (body.scope_mode !== undefined && body.scope_mode !== (scope.mode || "business_context")) || (legacy && body.scope_mode !== "legacy_organization")) throw Error("Explorer response scope unavailable");
  if (body.customer) person(body.customer);
  for (const row of body.customers || []) person(row.customer);
  for (const row of body.orders || []) order(row.order || row);
  return body;
}
