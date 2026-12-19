import { resolveApplicationSession } from "@/lib/identity/application-session";
import { commercePersistenceRequest } from "@/lib/commerce/supabase-control-repository";
import { createProductCostsHandler } from "@/lib/product-costs/handler";
const handle = createProductCostsHandler({
  resolve: resolveApplicationSession,
  rpc: async parameters => {
    const rows = await commercePersistenceRequest("rpc/tracekit_product_costs_v1", { method: "POST", body: JSON.stringify(parameters) });
    if (rows.length !== 1) throw new Error("Invalid response");
    return rows[0];
  },
});
export const GET = handle;
export const POST = handle;
