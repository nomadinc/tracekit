import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { runNext29ScheduledOrderCreatedWebhook } from "@/lib/commerce/next29-webhook-canary";
import { resolveNext29WebhookSigningSecret } from "@/lib/commerce/next29-webhook-signing-secret";
import { next29ProductionWebhookReady } from "@/lib/commerce/next29-webhook-readiness";
import { commercePersistenceRequest } from "@/lib/commerce/supabase-control-repository";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BODY_BYTES = 256_000;

function headers(requestId: string) {
  return { "x-tracekit-request-id": requestId, "cache-control": "no-store" };
}

function fail(requestId: string, status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, code, message, requestId }, { status, headers: headers(requestId) });
}

export async function POST(request: Request, context: { params: Promise<{ connectionId: string }> }) {
  const requestId = randomUUID();
  const startedAt = Date.now();
  try {
    const configured = String(process.env.TRACEKIT_NEXT29_WEBHOOK_RUNTIME_ENV || "").trim().toLowerCase();
    const vercelEnvironment = String(process.env.VERCEL_ENV || "").trim().toLowerCase();

    // Fail closed unless the explicit runtime mode matches the Vercel environment.
    // Production processing requires both runtime_env=production and VERCEL_ENV=production.
    if (
      !(
        (configured === "staging" && vercelEnvironment !== "production") ||
        (configured === "production" && vercelEnvironment === "production")
      )
    ) {
      return fail(requestId, 404, "webhook_runtime_unavailable", "29Next webhook runtime is unavailable in this environment.");
    }
    if (configured === "production" && !(await next29ProductionWebhookReady(commercePersistenceRequest,process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED,process.env.COMMERCE_PUBLICATION_RUNTIME_REVISION))) {
      return fail(requestId, 404, "webhook_runtime_unavailable", "29Next webhook runtime is unavailable in this environment.");
    }

    const signature = String(request.headers.get("x-29next-signature") || "").trim();
    if (!signature) return fail(requestId, 400, "signature_missing", "29Next signature header is required.");

    const rawBody = new Uint8Array(await request.arrayBuffer());
    if (!rawBody.length || rawBody.length > MAX_BODY_BYTES) {
      return fail(requestId, 413, "invalid_payload_size", "Webhook payload size is outside the runtime limit.");
    }

    const { connectionId } = await context.params;
    const signingSecret = await resolveNext29WebhookSigningSecret({ connectionId });

    const result = await runNext29ScheduledOrderCreatedWebhook({ connectionId, rawBody, signature, signingSecret });

    console.info("next29_webhook_runtime", {
      requestId,
      connectionId,
      eventId: result.eventId,
      eventType: "order.created",
      duplicate: result.duplicate,
      orderNumberPresent: Boolean(result.orderNumber),
      durationMs: Date.now() - startedAt,
    });

    return NextResponse.json(
      { ok: true, accepted: true, duplicate: result.duplicate, eventId: result.eventId, requestId },
      { status: 200, headers: headers(requestId) },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    const persistenceStatus = error && typeof error === "object" && "status" in error
      ? Number((error as { status?: unknown }).status)
      : null;
    const persistenceCode = error && typeof error === "object" && "databaseCode" in error
      ? String((error as { databaseCode?: unknown }).databaseCode ?? "").replace(/[^a-z0-9_.-]/gi, "_").slice(0, 80) || null
      : null;

    console.error("next29_webhook_runtime_failed", {
      requestId,
      error: message.replace(/Bearer\s+[^\s]+/gi, "Bearer <redacted>").slice(0, 300),
      persistenceStatus,
      persistenceCode,
      durationMs: Date.now() - startedAt,
    });

    if (/signature verification failed/i.test(message)) return fail(requestId, 401, "signature_unverified", "29Next webhook signature verification failed.");
    if (/accepts only order\.created/i.test(message)) return fail(requestId, 422, "event_not_enabled", "This webhook runtime currently accepts only order.created events.");
    if (/unavailable|requires exactly one active provider account|schedules to remain disabled|another commerce sync|webhook order schedule|receipt identity mismatch/i.test(message)) {
      const response=fail(requestId, 409, "webhook_runtime_gate_failed", "29Next webhook runtime safety gate failed.");
      response.headers.set("retry-after","60");
      return response;
    }
    return fail(requestId, 500, "webhook_runtime_failed", "29Next webhook runtime failed.");
  }
}
