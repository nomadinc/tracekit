export type AdminAuthEnv = { TK_SECRET_KEY?: string; TK_SECRET_KEY_STAGING?: string };

/** Legacy global processor namespaces are never a customer onboarding API. */
export async function legacyPaymentRequiresAdmin(req: Request) {
  if (req.method === "OPTIONS") return false;
  const path = new URL(req.url).pathname;
  if (/^\/v1\/integrations\/(?:paypal|nmi)(?:[\/-]|$)/.test(path)) return true;
  if (req.method !== "POST" || !["/v1/integrations/save-credentials", "/v1/integrations/test-connect"].includes(path)) return false;
  const body = await req.clone().json().catch(() => null) as { platform?: unknown } | null;
  return /^(?:paypal|nmi)(?::|$)/.test(String(body?.platform || "").trim().toLowerCase());
}

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "Content-Type, Authorization, X-TK-Secret, X-Webhook-Signature",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    },
  });
}

export function adminAuthError(req: Request, env: AdminAuthEnv) {
  const expected = [env.TK_SECRET_KEY, env.TK_SECRET_KEY_STAGING].map((value) => String(value || "").trim()).filter(Boolean);
  if (!expected.length) return json({ ok: false, error: "admin_auth_not_configured" }, 500);
  const headerSecret = String(req.headers.get("x-tk-secret") || "").trim();
  const authorization = String(req.headers.get("authorization") || "").trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  const supplied = headerSecret || String(bearerMatch?.[1] || "").trim();
  if (supplied && expected.includes(supplied)) return null;
  return json({ ok: false, error: "unauthorized" }, 401);
}
