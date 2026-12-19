// Owner-defined sales source and initial store route. Additional stores require
// their own verified connection/account route. Provider IDs remain store-scoped.
export const stemLabsSalesPolicy = {
  organizationId: "8f6bb14b-2126-49b8-bfdb-c60edbc3549b",
  accountId: "4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d",
  connectionId: "4e644c93-7839-4a82-8470-1c6f25825f26",
  providerAccountId: "e7c2b1e5-8465-4341-8f8c-89bc05cca367",
  businessContextId: "stem-labs-8f6bb14b",
  salesPlatform: "next29",
} as const;

export function isStemLabsSalesScope(organizationId: unknown, accountId: unknown) {
  return organizationId === stemLabsSalesPolicy.organizationId && accountId === stemLabsSalesPolicy.accountId;
}

// Match the historical cohort's PostgreSQL JSON text comparison.
export function isStemLabsNext29Test(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const source = raw as Record<string, unknown>;
  return [source.is_test, source.test].some(flag => flag === true || flag === "true");
}

export function stemLabsNext29InsertContext(order: Record<string, unknown>) {
  const raw = order.raw_json;
  if (!isStemLabsSalesScope(order.organization_id, order.account_id) ||
      order.platform !== stemLabsSalesPolicy.salesPlatform ||
      order.connection_id !== stemLabsSalesPolicy.connectionId ||
      order.provider_account_id !== stemLabsSalesPolicy.providerAccountId ||
      !raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  if (isStemLabsNext29Test(raw)) return undefined;
  return stemLabsSalesPolicy.businessContextId;
}
