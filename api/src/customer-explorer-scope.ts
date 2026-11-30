import { assertExplorerReadBody } from "../../shared/explorer-read-scope.ts";
export type ExplorerCoreScope = { organization_id: string; business_context_id: string; workspace_id: string };
/** The private transport is not authority to read an arbitrary or inactive context. */
export async function resolveExplorerCoreScope(db: any, params: URLSearchParams): Promise<ExplorerCoreScope> {
  for (const key of ["organization_id", "business_context_id", "workspace_id"]) if (params.getAll(key).length !== 1) throw Error("Explorer scope unavailable");
  const organization_id = params.get("organization_id") || "";
  const business_context_id = params.get("business_context_id") || "";
  if (!organization_id || !business_context_id || params.get("workspace_id") !== business_context_id) throw Error("Explorer scope unavailable");
  const { data, error } = await db.from("tracekit_business_contexts").select("id,organization_id,status")
    .eq("id", business_context_id).eq("organization_id", organization_id).eq("status", "active").limit(2);
  if (error || data?.length !== 1 || data[0].id !== business_context_id || data[0].organization_id !== organization_id || data[0].status !== "active") throw Error("Explorer scope unavailable");
  return { organization_id, business_context_id, workspace_id: business_context_id };
}

export function assertExplorerCoreResult(body: any, scope: ExplorerCoreScope) {
  return assertExplorerReadBody(body, { organizationId: scope.organization_id, businessContextId: scope.business_context_id });
}
