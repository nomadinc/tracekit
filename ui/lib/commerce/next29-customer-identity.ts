import { randomUUID } from "node:crypto";
import type { Next29CanonicalExpansion } from "../../../api/src/connectors/next29/expansion.ts";

type Scope = { organizationId:string; connectionId:string; providerAccountId:string };
type Request = (path:string, init?:RequestInit) => Promise<Record<string,unknown>[]>;

/** Resolve only the exact provider customer key. Never pick one ambiguous person. */
export async function persistNext29CustomerIdentity(request:Request, scope:Scope, evidenceId:string, expansion:Next29CanonicalExpansion) {
  const customer = expansion.customer;
  if (!customer) return;
  const filter = `organization_id=eq.${encodeURIComponent(scope.organizationId)}&connection_id=eq.${encodeURIComponent(scope.connectionId)}&provider_account_id=eq.${encodeURIComponent(scope.providerAccountId)}&source_type=eq.provider_customer_id&source_id=eq.${encodeURIComponent(customer.providerCustomerId)}`;
  const identities = await request(`person_source_identities?${filter}&select=person_id,status&limit=2`);
  if (identities.length > 1 || identities.some(row => row.status !== "observed" || typeof row.person_id !== "string")) {
    throw new Error("29Next customer identity unavailable.");
  }
  const now = new Date().toISOString();
  const values = {display_name:customer.displayName,primary_email:customer.email,primary_phone:customer.phone,last_seen_at:now};
  if (!identities.length) {
    const personId = randomUUID();
    await request("people",{method:"POST",body:JSON.stringify({id:personId,workspace_id:scope.organizationId,organization_id:scope.organizationId,status:"active",...values,first_seen_at:now,metadata:{provider:"next29"}})});
    await request("person_source_identities",{method:"POST",body:JSON.stringify({organization_id:scope.organizationId,person_id:personId,connection_id:scope.connectionId,provider_account_id:scope.providerAccountId,source_type:"provider_customer_id",source_id:customer.providerCustomerId,confidence:1,status:"observed",first_seen_at:now,last_seen_at:now,evidence_id:evidenceId,metadata:{provider:"next29"}})});
    return;
  }
  const personId = String(identities[0].person_id);
  const personFilter = `id=eq.${encodeURIComponent(personId)}&organization_id=eq.${encodeURIComponent(scope.organizationId)}&workspace_id=eq.${encodeURIComponent(scope.organizationId)}&status=eq.active`;
  const people = await request(`people?${personFilter}&select=id&limit=2`);
  if (people.length !== 1 || people[0].id !== personId) throw new Error("29Next customer identity unavailable.");
  const foreign = await request(`person_source_identities?person_id=eq.${encodeURIComponent(personId)}&status=in.(observed,verified)&or=(organization_id.neq.${encodeURIComponent(scope.organizationId)},organization_id.is.null,connection_id.neq.${encodeURIComponent(scope.connectionId)},connection_id.is.null,provider_account_id.neq.${encodeURIComponent(scope.providerAccountId)},provider_account_id.is.null)&select=person_id&limit=1`);
  if (foreign.length) throw new Error("29Next customer identity unavailable.");
  // Match the publisher's cross-source conflict rule BEFORE changing contacts.
  // Preserve the original source evidence and canonical person; the publisher
  // independently validates current source and rejects cross-source identities.
  const updated = await request(`people?${personFilter}&select=id`,{method:"PATCH",body:JSON.stringify({...values,updated_at:now})});
  if (updated.length !== 1 || updated[0].id !== personId) throw new Error("29Next customer identity changed.");
}
