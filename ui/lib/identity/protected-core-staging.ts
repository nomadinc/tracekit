/** Server adapter only. Configuration comes from the protected deployment, never
 * browser headers/query parameters. No configuration means unchanged live routing. */
type Environment = Record<string, string | undefined>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const allowedRead = /^\/v1\/(?:customers(?:\/[^?#]*)?|customer-orders|home|executive-dashboard|health)$/;
const deny = (): never => { throw new Error('protected_core_staging_unavailable'); };
function origin(value: string | undefined) {
  if (!value) return deny();
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password || url.port) return deny();
  return url;
}
export function protectedCoreReadFetch(requestUrl: string, liveBase: string, transport: typeof fetch,
  env: Environment, now = Date.now()): typeof fetch {
  if (env.TRACEKIT_CORE_STAGING_MODE === undefined) {
    if (Object.keys(env).some(key => key.startsWith('TRACEKIT_CORE_STAGING_') && env[key] !== undefined)) return deny();
    return transport;
  }
  if (env.TRACEKIT_CORE_STAGING_MODE !== 'protected-v1') return deny();
  const incoming = new URL(requestUrl);
  if (incoming.protocol !== 'https:' || incoming.username || incoming.password || incoming.port || incoming.hash) return deny();
  let liveOrigins: unknown;
  try { liveOrigins = JSON.parse(env.TRACEKIT_CORE_STAGING_LIVE_ORIGINS || 'null'); } catch { return deny(); }
  if (!Array.isArray(liveOrigins) || !liveOrigins.length || liveOrigins.some(v => typeof v !== 'string' || origin(v).origin !== v)) return deny();
  // Live-host behavior does not depend on the short-lived staging credential.
  if (liveOrigins.includes(`https://${env.VERCEL_URL}`)) return deny();
  if (liveOrigins.includes(incoming.origin)) return transport;
  if (env.VERCEL_ENV !== 'production' || !/^tracekit-[a-z0-9]+-tracekit\.vercel\.app$/.test(env.VERCEL_URL || '') || incoming.host !== env.VERCEL_URL) return deny();
  const version = env.TRACEKIT_CORE_STAGING_VERSION_ID || '';
  const worker = env.TRACEKIT_CORE_STAGING_WORKER_HOST || '';
  if (!uuid.test(version) || worker !== 'tracekit-api.anthony-d15.workers.dev') return deny();
  const target = origin(env.TRACEKIT_CORE_STAGING_ORIGIN);
  if (target.hostname !== `${version.slice(0, 8)}-${worker}`) return deny();
  const expiry = Date.parse(env.TRACEKIT_CORE_STAGING_EXPIRES_AT || '');
  if (!Number.isFinite(expiry) || expiry <= now || expiry - now > 2 * 60 * 60 * 1000) return deny();
  const client = env.CF_ACCESS_CLIENT_ID, secret = env.CF_ACCESS_CLIENT_SECRET;
  if (!client || !secret || /[\r\n]/.test(client + secret)) return deny();
  const live = origin(liveBase);
  return async (input, init) => {
    if (typeof input !== 'string') return deny();
    const url = new URL(input);
    if (url.origin !== live.origin || url.username || url.password || url.hash || init?.method !== 'GET' || init.body != null || !allowedRead.test(url.pathname) || /%2f|%5c|%2e/i.test(url.pathname)) return deny();
    const headers = new Headers(init.headers);
    if (headers.has('cookie') || headers.has('CF-Access-Client-Id') || headers.has('CF-Access-Client-Secret')) return deny();
    headers.set('CF-Access-Client-Id', client); headers.set('CF-Access-Client-Secret', secret);
    const response = await transport(`${target.origin}${url.pathname}${url.search}`, { ...init, headers, redirect: 'error', cache: 'no-store' });
    if (response.status >= 300 && response.status < 400) return deny();
    return response;
  };
}
