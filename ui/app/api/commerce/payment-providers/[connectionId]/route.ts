import { resolveApplicationSession } from "@/lib/identity/application-session";
import { paymentConnectionView } from "@/lib/commerce/payment-view";
import { commercePersistenceRequest } from "@/lib/commerce/supabase-control-repository";
import { authorizePaymentContext } from "@/lib/commerce/payment-service";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: { params: Promise<{ connectionId: string }> }) {
  try {
    const resolution = await resolveApplicationSession();
    if (resolution.kind !== "authenticated") return Response.json({ ok: false }, { status: 404 });
    const { connectionId } = await context.params;
    return Response.json({ ok: true, ...await paymentConnectionView(resolution.session, connectionId, commercePersistenceRequest) }, { headers: { "cache-control": "no-store, private" } });
  } catch { return Response.json({ ok: false, code: "payment_connection_unavailable" }, { status: 404 }); }
}
export async function POST(request: Request, context: { params: Promise<{ connectionId: string }> }) {
  if (request.headers.get("origin") !== new URL(request.url).origin || (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin")) return Response.json({ ok: false }, { status: 403 });
  try {
    const resolution = await resolveApplicationSession();
    if (resolution.kind !== "authenticated") return Response.json({ ok: false }, { status: 404 });
    const { connectionId } = await context.params;
    const body = await request.json() as { businessContextId: string; action: string };
    if (!body || Object.keys(body).some(key => !["businessContextId", "action"].includes(key))) return Response.json({ ok: false }, { status: 400 });
    const scope = authorizePaymentContext(resolution.session, body.businessContextId, true);
    await commercePersistenceRequest("rpc/payment_manage_connection", { method: "POST", body: JSON.stringify({ p_actor: resolution.session.user.id,
      p_identity: resolution.session.externalWorkosUserId, p_membership: resolution.session.membership.id, p_org: scope.organizationId,
      p_context: body.businessContextId, p_connection: connectionId, p_action: body.action }) });
    return Response.json({ ok: true });
  } catch { return Response.json({ ok: false, code: "payment_management_held" }, { status: 409 }); }
}
