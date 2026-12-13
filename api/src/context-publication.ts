import type { ExplorerCoreScope } from "./customer-explorer-scope.ts";

const publicationRelations: Readonly<Record<string, string>> = {
  people: "tracekit_explorer_published_people",
  tracekit_customer_order_read_model: "tracekit_explorer_published_orders",
  journeys: "tracekit_explorer_published_journeys",
  journey_events: "tracekit_explorer_published_journey_events",
};

/** Call only after resolving and authorizing the requested explorer scope. */
export async function publishedExplorerRepository(database: any, scope: ExplorerCoreScope) {
  if (scope.scope_mode === "legacy_organization" || !scope.business_context_id) return database;
  const { data, error } = await database.from("tracekit_context_publication_routes")
    .select("business_context_id").eq("organization_id",scope.organization_id)
    .eq("business_context_id",scope.business_context_id).not("activated_at","is",null).limit(1);
  if (error || !Array.isArray(data)) throw new Error("Publication routing unavailable");
  if (!data.length) return database;
  return {
    from(table: string) {
      return database.from(publicationRelations[table] ?? table);
    },
  };
}

export function commerceOrderPublicationBody(input: {
  organizationId:string; connectionId:string; providerAccountId:string;
  canonicalOrderId:string; evidenceId:string;
}) {
  return JSON.stringify({
    p_organization:input.organizationId, p_connection:input.connectionId,
    p_provider_account:input.providerAccountId, p_canonical_order:input.canonicalOrderId,
    p_evidence:input.evidenceId,
  });
}
