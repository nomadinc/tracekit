import { projectCoreCustomerRead } from "./core-read-projection";
import type { TraceKitSessionContext } from "./persistent-types";
/** Availability is not a monetary value; retain only the bounded status metadata. */
export function projectExplorerCustomerRead(body: any, session: TraceKitSessionContext) {
  const result = projectCoreCustomerRead(body, session) as Record<string, unknown>;
  if (!body?.enrichment) return result;
  const enrichment: Record<string, { state: string }> = {};
  for (const key of ["journeys", "attribution", "commissions", "identity_events"]) {
    const state = body.enrichment[key]?.state;
    if (state === "available" || state === "unavailable") enrichment[key] = { state };
  }
  return { ...result, enrichment };
}
