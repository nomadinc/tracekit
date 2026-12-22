import { runDuePaymentSchedules } from "@/lib/commerce/payment-providers";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false }, { status: 401 });
  try { return Response.json({ ok: true, results: await runDuePaymentSchedules() }); }
  catch { return Response.json({ ok: false, code: "payment_scheduler_unavailable" }, { status: 503 }); }
}
