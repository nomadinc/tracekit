import { checkNext29OnboardingWebhook } from "@/lib/commerce/next29-onboarding-webhook-check";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { resolveApplicationSession } from "@/lib/identity/application-session";
import { createCommerceControlPlane } from "@/lib/commerce/server-control-plane";
import { MemoryCommerceEvidenceStore } from "@/lib/commerce/evidence-store";
import { CommerceProviderConnectionVerifier } from "@/lib/commerce/provider-verifier";
import { normalizeNext29Store, serializeNext29ConnectionCredential } from "@/lib/commerce/next29-verifier";
import { publicationOnboardingScope, bindVerifiedPublication } from "@/lib/commerce/publication-onboarding";
import { commercePersistenceRequest } from "@/lib/commerce/supabase-control-repository";

const responseHeaders = (requestId: string) => ({ "x-tracekit-request-id": requestId });
const success = (requestId: string, body: Record<string, unknown>, status = 200) => NextResponse.json({ ok: true, ...body, requestId }, { status, headers: responseHeaders(requestId) });
const failure = (requestId: string, status: number, code: string, message: string, retryable = false) => NextResponse.json({ ok: false, code, message, requestId, retryable }, { status, headers: responseHeaders(requestId) });

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return (!origin || origin === new URL(request.url).origin) && (!fetchSite || fetchSite === "same-origin");
}

function idempotencyKey(request: Request) {
  const value = request.headers.get("idempotency-key");
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    if (!sameOrigin(request)) return failure(requestId, 403, "request_verification_failed", "Request verification failed.");
    const resolution = await resolveApplicationSession();
    if (resolution.kind !== "authenticated" || !resolution.session.activeOrganization) {
      return failure(requestId, 404, "resource_unavailable", "The requested resource is unavailable.");
    }
    const setupRequestId = idempotencyKey(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!setupRequestId || !body || typeof body.displayName !== "string" || !body.displayName.trim()) {
      return failure(requestId, 400, "invalid_request", "Check the 29Next connection details and try again.");
    }

    const store = normalizeNext29Store(body.store);
    if (!store) return failure(requestId, 400, "invalid_request", "Enter a valid 29Next store slug or store domain.");
    const onboardingEnabled = process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED === "true";
    let onboarding: ReturnType<typeof publicationOnboardingScope> | null = null;
    if (onboardingEnabled) {
      try { onboarding = publicationOnboardingScope(resolution.session, {
        businessContextId: body.businessContextId, importFrom: body.importFrom, requestId: setupRequestId, financialPurpose:body.financialPurpose,
      }); } catch { return failure(requestId, 400, "invalid_publication_scope", "Select an available workspace and valid import start date."); }
    }

    let credentialSecret: string;
    try {
      credentialSecret = serializeNext29ConnectionCredential({ store, accessToken: body.accessToken });
    } catch (error) {
      return failure(requestId, 400, "invalid_request", error instanceof Error ? error.message : "Check the 29Next connection details and try again.");
    }

    const plane = createCommerceControlPlane({ evidenceStore: new MemoryCommerceEvidenceStore(), verifier: new CommerceProviderConnectionVerifier() });
    const connection = await plane.createConnection(resolution.session, resolution.session.activeOrganization.id, {
      provider: "next29",
      displayName: body.displayName.trim().slice(0, 100),
      environment: "production",
      setupRequestId,
    });
    const providerAccount = await plane.upsertProviderAccount(resolution.session, connection.id, { externalId: store });
    const credential = await plane.credentialStatus(resolution.session, connection.id);
    if (credential.status === "missing") {
      try {
        await plane.createCredential(resolution.session, connection.id, credentialSecret);
      } catch (error) {
        if ((await plane.credentialStatus(resolution.session, connection.id)).status === "missing") throw error;
      }
    }

    try {
      await plane.verifyConnection(resolution.session, connection.id);
    } catch {
      return success(requestId, { connectionId: connection.id, verified: false, status: "degraded", provider: "next29",
        message: "29Next credentials were saved securely, but one or more read scopes could not be verified." }, 201);
    }
    try {
      let webhook = null;
      if (onboarding) {
        try { webhook = await checkNext29OnboardingWebhook(resolution.session, connection.id, providerAccount.id); }
        catch { return failure(requestId, 409, "webhook_destination_unverified", "The store is verified, but its TraceKit webhook destination could not be verified. Check the connection destination and webhook read access before completing setup."); }
      }
      const publication = onboarding ? await bindVerifiedPublication(commercePersistenceRequest, onboarding,
        connection.id, providerAccount.id, process.env.COMMERCE_PUBLICATION_RUNTIME_REVISION || "") : null;
      return success(requestId, {
        connectionId: connection.id,
        verified: true,
        status: "connected",
        provider: "next29",
        publication,
        webhook,
        message: "29Next connected and read scopes verified successfully.",
      }, 201);
    } catch {
      return failure(requestId, 409, "publication_onboarding_pending", "The store is verified. Workspace setup is not complete; retry this connection setup or review its publication status.");
    }
  } catch {
    return failure(requestId, 500, "internal_error", "TraceKit could not complete the 29Next connection operation.", true);
  }
}
