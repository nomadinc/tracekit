const PUBLIC_PATH_PREFIXES = ["/auth/", "/api/health"] as const;

export function isPublicAuthenticationPath(pathname: string) {
  return PUBLIC_PATH_PREFIXES.some((prefix) => pathname === prefix.replace(/\/$/, "") || pathname.startsWith(prefix));
}

export function isStaticAssetPath(pathname: string) {
  return (
    pathname.startsWith("/_next/") ||
    ["/favicon.ico", "/robots.txt", "/sitemap.xml", "/manifest.webmanifest"].includes(pathname) ||
    /\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff|woff2|ttf|otf|eot|txt|xml|json|webmanifest)$/i.test(pathname)
  );
}

export function isProtectedApplicationPath(pathname: string) {
  return !isPublicAuthenticationPath(pathname) && !isStaticAssetPath(pathname);
}

export function shouldBlockLegacyRealDataProxy(pathname: string, realDataEnabled: boolean) {
  // This exact route resolves platform membership and capability before using
  // canonical provisioning RPCs; it is not a legacy unscoped data proxy.
  if (pathname === "/api/platform/admin") return false;
  // These exact handlers resolve persistent organization/cost permissions and
  // call the independently scoped database RPC. Unknown cost routes stay blocked.
  if (["/api/product-costs/catalog", "/api/product-costs/profitability", "/api/product-costs/rules", "/api/product-costs/rules/update", "/api/product-costs/rules/delete", "/api/product-costs/import", "/api/product-costs/import/preview"].includes(pathname)) return false;
  // Exact canonical Order profitability handler independently verifies persistent tenant/financial scope.
  if (/^\/api\/orders\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/profitability$/i.test(pathname)) return false;
  return realDataEnabled && pathname.startsWith("/api/") && pathname !== "/api/health" && !pathname.startsWith("/api/session/");
}
