export async function financialContextOrderRelation(
  db: { request(path: string): Promise<Array<Record<string, unknown>>> },
  organizationId: string,
  contextId: string,
) {
  const routes = await db.request(
    `tracekit_context_publication_routes?organization_id=eq.${encodeURIComponent(organizationId)}&business_context_id=eq.${encodeURIComponent(contextId)}&activated_at=not.is.null&select=business_context_id&limit=1`,
  );
  if (routes.some(route => route.business_context_id !== contextId)) throw new Error("Publication routing unavailable");
  return routes.length ? "tracekit_financial_published_orders" : "platform_orders";
}
