import { projectCoreCustomerRead } from "@/lib/identity/core-read-projection";
import { NextResponse } from "next/server";
import { scopedCoreGet } from "@/lib/identity/scoped-core-proxy";
export async function GET(request: Request) {
  const result = await scopedCoreGet("/v1/customer-orders", request.url, "orders.view", (body, session) => ({ ...body, orders: (body.orders || []).map((entry: any) => {
    const order = projectCoreCustomerRead(entry.order, session) as Record<string, unknown>;
    if (!session.effectivePermissions.includes("orders.view_financials") || !session.effectivePermissions.includes("financials.view")) delete order.gross_amount;
    return { ...entry, order, customer: entry.customer ? { id: entry.customer.id, ...(session.effectivePermissions.includes("customers.view") ? { display_name: entry.customer.display_name } : {}) } : null };
  }) }), undefined, "commerce-v1");
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
