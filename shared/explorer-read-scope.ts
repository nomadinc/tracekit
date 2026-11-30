export type ExplorerReadScope = { organizationId: string; businessContextId: string };
export function assertExplorerReadBody(body: any, scope: ExplorerReadScope) {
  const person = (row: any) => {
    if (!row || row.organization_id !== scope.organizationId || row.workspace_id !== scope.businessContextId) throw Error("Explorer person scope unavailable");
  };
  const order = (row: any) => {
    if (!row || row.organization_id !== scope.organizationId || row.workspace_id !== scope.businessContextId || row.business_context_id !== scope.businessContextId) throw Error("Explorer order scope unavailable");
  };
  if (!body || body.organization_id !== scope.organizationId || body.business_context_id !== scope.businessContextId || body.workspace_id !== scope.businessContextId) throw Error("Explorer response scope unavailable");
  if (body.customer) person(body.customer);
  for (const row of body.customers || []) person(row.customer);
  for (const row of body.orders || []) order(row.order || row);
  return body;
}
