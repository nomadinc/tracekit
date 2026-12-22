import "server-only";
import { createScopedCoreProxy } from "./scoped-core-runtime";
import { protectedCoreReadFetch } from "./protected-core-staging";
import { traceKitCoreAdminSecret } from "@/lib/core/admin-credential";

import { resolveApplicationSession } from "@/lib/identity/application-session";

function apiBaseUrl() {
  return String(
    process.env.TRACEKIT_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_BASE ||
    "http://127.0.0.1:8787"
  ).replace(/\/+$/, "");
}

function adminSecret() {
  return traceKitCoreAdminSecret();
}

const proxy = createScopedCoreProxy({ resolveSession: resolveApplicationSession, apiBaseUrl, adminSecret, fetch: (...args) => fetch(...args) });
export async function scopedCoreGet(...args: Parameters<typeof proxy.scopedCoreGet>) {
  try {
    const transport = protectedCoreReadFetch(args[1], apiBaseUrl(), fetch, process.env);
    if (transport === fetch) return proxy.scopedCoreGet(...args);
    return createScopedCoreProxy({ resolveSession: resolveApplicationSession, apiBaseUrl, adminSecret, fetch: transport }).scopedCoreGet(...args);
  } catch { return { status: 503, body: { error: "The requested data is temporarily unavailable." } }; }
}
export async function scopedCorePost(...args: Parameters<typeof proxy.scopedCorePost>) {
  try {
    if (protectedCoreReadFetch(args[1].url, apiBaseUrl(), fetch, process.env) !== fetch) {
      return { status: 403, body: { error: "Protected staging supports read-only acceptance." } };
    }
    return proxy.scopedCorePost(...args);
  } catch { return { status: 503, body: { error: "The requested data is temporarily unavailable." } }; }
}
