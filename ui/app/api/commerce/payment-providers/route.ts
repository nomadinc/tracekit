import { requirePermission } from "@/lib/identity/authorization-gateway";
import { resolveApplicationSession } from "@/lib/identity/application-session";
import { onboardPaymentProvider, type PaymentSetup } from "@/lib/commerce/payment-service";
import { paymentAdapters, paymentEncryptionKey } from "@/lib/commerce/payment-providers";
import { commercePersistenceRequest } from "@/lib/commerce/supabase-control-repository";
import { scopedPaymentConnections } from "@/lib/commerce/payment-connection-scope";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin || (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin")) return Response.json({ ok: false }, { status: 403 });
  try {
    const resolution = await resolveApplicationSession();
    if (resolution.kind !== "authenticated") return Response.json({ ok: false }, { status: 404 });
    const body = await request.json() as PaymentSetup;
    const allowed = ["provider", "environment", "displayName", "externalAccountId", "businessContextId", "importFrom", "setupRequestId", "secret", "merchantOwnershipConfirmed", "assuranceMode"];
    if (!body || Object.keys(body).some(key => !allowed.includes(key))) return Response.json({ ok: false }, { status: 400 });
    const result = await onboardPaymentProvider(resolution.session, body, { request: commercePersistenceRequest, adapters: paymentAdapters, key: paymentEncryptionKey() });
    return Response.json({ ok: true, ...result });
  } catch (error) {
    const stripeCodes = new Set(["restricted_key_required", "account_identity_mismatch", "grant_required_read_permissions", "rotate_or_reauthorize_key", "stripe_key_environment_mismatch"]);
    const known = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    const code = stripeCodes.has(known) ? known : error instanceof Error && /^(?:payment|paypal|nmi)_[a-z0-9_]{1,70}$/.test(error.message) ? error.message : "payment_connection_unavailable";
    return Response.json({ ok: false, code }, { status: 409 });
  }
}
export async function GET() {
  try {
    const resolution = await resolveApplicationSession();
    if (resolution.kind !== "authenticated" || !resolution.session.activeOrganization) return Response.json({ ok: false }, { status: 404 });
    requirePermission(resolution.session, "connectors.view");
    const rows = await commercePersistenceRequest(`commerce_provider_connections?organization_id=eq.${encodeURIComponent(resolution.session.activeOrganization.id)}&provider=in.(paypal,nmi,stripe)&metadata->>payment_onboarding_version=eq.1&select=id,organization_id,account_id,provider,display_name,status,capabilities,last_error_code,metadata`);
    const scoped = await scopedPaymentConnections(resolution.session, rows, commercePersistenceRequest);
    return Response.json({ ok: true, connections: scoped.map(({id,provider,display_name,status,capabilities,last_error_code})=>({id,provider,display_name,status,capabilities,last_error_code})) }, { headers: { "cache-control": "no-store, private" } });
  } catch { return Response.json({ ok: false }, { status: 404 }); }
}
