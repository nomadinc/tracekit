import "server-only";
import { createCommerceControlPlane } from "./server-control-plane";
import { MemoryCommerceEvidenceStore } from "./evidence-store";
import { commercePersistenceRequest } from "./supabase-control-repository";
import { parseNext29ConnectionCredential } from "./next29-verifier";
import { verifyNext29WebhookOwnership } from "./next29-webhook-ownership";
import type { TraceKitSessionContext } from "../identity/persistent-types";

export async function checkNext29OnboardingWebhook(session: TraceKitSessionContext, connectionId: string, providerAccountId: string) {
  if (!session.activeOrganization) throw new Error("Connection unavailable.");
  const plane = createCommerceControlPlane({ evidenceStore: new MemoryCommerceEvidenceStore() });
  const credential = parseNext29ConnectionCredential(await plane.resolveCredentialForExecution(session, connectionId));
  return verifyNext29WebhookOwnership({ request: commercePersistenceRequest, scope: { accountId: session.activeAccount.id, organizationId: session.activeOrganization.id }, connectionId, providerAccountId, credential });
}
