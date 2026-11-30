import { AuthorizationDeniedError, requireResourceScope } from "../identity/authorization-gateway";
import type { TraceKitSessionContext } from "../identity/persistent-types";
import { parseCsv } from "./csv";
import { isProductCostCurrency } from "./currencies";

type Dependencies = {
  resolve: () => Promise<{ kind: string; session?: TraceKitSessionContext }>;
  rpc: (parameters: Record<string, unknown>) => Promise<unknown>;
};
const unavailable = () => Response.json({ error: "The requested resource is unavailable." }, { status: 404 });
const fields = new Set(["id", "platform", "product_name", "sku", "product_type", "package_quantity", "package_cost", "shipping_cost", "shipping_basis", "allow_unit_fallback", "currency", "is_active"]);
export function createProductCostsHandler(deps: Dependencies) {
  return async function handle(request: Request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/product-costs\//, "");
    const read = request.method === "GET" && path === "catalog";
    const operations: Record<string, string> = { rules: "save", "rules/update": "save", "rules/delete": "delete", "import/preview": "preview", import: "import" };
    if (!read && (request.method !== "POST" || !operations[path])) return unavailable();
    if (!read && request.headers.get("origin") !== url.origin) return Response.json({ error: "Request verification failed." }, { status: 403 });
    // No caller scope, actor or connection hints: the persistent session is authoritative.
    if (Array.from(url.searchParams.keys()).some(key => key !== "organization_id") || url.searchParams.getAll("organization_id").length !== 1) return unavailable();
    try {
      const resolution = await deps.resolve();
      const session = resolution.session;
      if (resolution.kind !== "authenticated" || !session?.activeOrganization || session.membership.organizationId !== session.activeOrganization.id) return unavailable();
      if (url.searchParams.get("organization_id") !== session.activeOrganization.id) return unavailable();
      requireResourceScope(session, session.activeOrganization.id, read ? "product_costs.view" : "product_costs.manage");
      let rows: unknown[] = [];
      if (!read) {
        const text = await request.text();
        if (text.length > 1024 * 1024) return Response.json({ error: "Import is too large." }, { status: 413 });
        const body = JSON.parse(text);
        if (!body || Array.isArray(body) || typeof body !== "object") return unavailable();
        if (path.startsWith("import")) {
          if (Object.keys(body).some(key => key !== "csv") || typeof body.csv !== "string") return unavailable();
          const parsed = parseCsv(body.csv);
          if (new Set(parsed.headers).size !== parsed.headers.length || parsed.headers.some(key => !fields.has(key)) || parsed.rows.length === 0 || parsed.rows.length > 500) return unavailable();
          rows = parsed.rows;
        } else {
          if (Object.keys(body).some(key => !fields.has(key))) return unavailable();
          rows = [body];
        }
      }
      // Validate the complete batch before dispatch; never default or rewrite saved currencies.
      if (!read && operations[path] !== "delete" && rows.some(row => !row || typeof row !== "object" || !isProductCostCurrency((row as Record<string, unknown>).currency))) {
        return Response.json({ error: "Select USD, GBP or EUR for every cost rule, including CSV rows." }, { status: 422, headers: { "Cache-Control": "no-store" } });
      }
      // Installed SQL defaults missing shipping to zero. Reject it before dispatch;
      // blank/unavailable is not a verified free-shipping cost, including CSV rows.
      if (!read && operations[path] !== "delete" && rows.some(row => {
        const value = (row as Record<string, unknown>).shipping_cost;
        return !((typeof value === "number" && Number.isFinite(value) && value >= 0) ||
          (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value))));
      })) return Response.json({ error: "Provide an explicit nonnegative shipping cost for every rule. Blank shipping is unavailable, not zero." }, { status: 422, headers: { "Cache-Control": "no-store" } });
      if (!read && operations[path] !== "delete" && rows.some(row => {
        const basis = (row as Record<string, unknown>).shipping_basis;
        return basis != null && basis !== "" && basis !== "per_order";
      })) return Response.json({ error: "Shipping basis must be per_order or blank." }, { status: 422, headers: { "Cache-Control": "no-store" } });
      const result = await deps.rpc({ p_operation: read ? "read" : operations[path], p_actor: session.user.id, p_identity: session.externalWorkosUserId, p_membership: session.membership.id, p_organization: session.activeOrganization.id, p_rows: rows, p_correlation: session.correlationId });
      if (!result || typeof result !== "object" || ((result as { ok?: boolean }).ok !== true || (result as { organizationId?: string }).organizationId !== session.activeOrganization.id)) throw new Error("Invalid result");
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return unavailable();
      return Response.json({ error: "Product costs are unavailable. No successful save has been confirmed." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  };
}
